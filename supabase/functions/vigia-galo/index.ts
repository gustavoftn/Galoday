// Vigia dos jogos do Galo: chamado pelo pg_cron a cada 15 segundos.
// Lê os jogos na API do site (ESPN), pega o placar ao vivo direto da ESPN
// para os jogos em andamento ou perto de começar, compara com o que viu na última vez
// e manda um aviso a todos os inscritos quando algo muda:
// início, gol (do Galo ou do adversário), gol anulado, intervalo, 2º tempo e fim.
import { db, lerConfig, vapid } from "../_shared/push.ts";

const API = "https://galoday.vercel.app/api/football";
const SITE = "https://galoday.vercel.app/";
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/soccer";

type Time = { name?: string; shortName?: string };
type Jogo = {
  id: string; eventId?: string; liga?: string; utcDate: string; status: string; clock?: string | null;
  homeTeam: Time; awayTeam: Time; competition?: { name?: string };
  score?: { fullTime?: { home: number | null; away: number | null } };
};
type Estado = { id: string; status: string; gols_mandante: number | null; gols_visitante: number | null; data_jogo: string | null };
type Aviso = { title: string; body: string; tag: string };

const normal = (s = "") => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const isGalo = (t: Time) => /atletico[\s-]*(mg|mineiro)/.test(normal(t?.name || t?.shortName));
const nome = (t: Time) => t?.shortName || t?.name || "?";
const aoVivo = (s: string) => s === "IN_PLAY" || s === "PAUSED";

// Mesma tradução de status da api/football.js
const STATUS: Record<string, string> = {
  STATUS_SCHEDULED: "TIMED", STATUS_IN_PROGRESS: "IN_PLAY", STATUS_FIRST_HALF: "IN_PLAY",
  STATUS_SECOND_HALF: "IN_PLAY", STATUS_EXTRA_TIME: "IN_PLAY", STATUS_HALFTIME: "PAUSED",
  STATUS_FINAL: "FINISHED", STATUS_FULL_TIME: "FINISHED", STATUS_FINAL_AET: "FINISHED", STATUS_FINAL_PEN: "FINISHED",
  STATUS_POSTPONED: "POSTPONED", STATUS_SUSPENDED: "SUSPENDED", STATUS_CANCELED: "CANCELLED", STATUS_ABANDONED: "CANCELLED",
};
type TipoStatus = { name?: string; state?: string };
function mapStatus(t?: TipoStatus) {
  if (t?.name && STATUS[t.name]) return STATUS[t.name];
  if (t?.state === "post") return "FINISHED";
  if (t?.state === "in") return "IN_PLAY";
  return "SCHEDULED";
}
function lerGols(v: unknown): number | null {
  const n = Number(typeof v === "object" && v ? (v as { value?: unknown; displayValue?: unknown }).value ?? (v as { displayValue?: unknown }).displayValue : v);
  return Number.isFinite(n) ? n : null;
}

// Jogo em andamento ou de 15 min antes até 3 h depois do horário marcado
function precisaAoVivo(m: Jogo, antes?: Estado) {
  if (!m.eventId || !m.liga || (["FINISHED", "CANCELLED", "POSTPONED"].includes(m.status) && !aoVivo(antes?.status || ""))) return false;
  if (aoVivo(m.status) || aoVivo(antes?.status || "")) return true;
  const dt = Date.now() - new Date(m.utcDate).getTime();
  return dt > -15 * 60e3 && dt < 3 * 3600e3;
}

// Placar ao vivo direto do resumo da partida na ESPN, que atualiza antes da agenda do time
// (de onde vem a API do site). Devolve null se a ESPN não respondeu.
async function placarAoVivo(m: Jogo): Promise<Partial<Jogo> | null> {
  try {
    const res = await fetch(`${ESPN}/${m.liga}/summary?event=${encodeURIComponent(m.eventId!)}`, {
      headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const comp = (await res.json()).header?.competitions?.[0];
    if (!comp?.status?.type) return null;
    type Lado = { homeAway?: string; score?: unknown };
    const casa = comp.competitors?.find((c: Lado) => c.homeAway === "home");
    const fora = comp.competitors?.find((c: Lado) => c.homeAway === "away");
    const status = mapStatus(comp.status.type);
    const temPlacar = ["FINISHED", "IN_PLAY", "PAUSED"].includes(status);
    return {
      status,
      clock: status === "IN_PLAY" ? comp.status.displayClock || null : null,
      score: { fullTime: { home: temPlacar ? lerGols(casa?.score) : null, away: temPlacar ? lerGols(fora?.score) : null } },
    };
  } catch (e) {
    console.warn("ESPN ao vivo falhou", m.id, (e as Error).message);
    return null;
  }
}

function avisos(m: Jogo, antes: Estado): Aviso[] {
  // Jogos antigos (ou de muito tempo atrás) não geram aviso, mesmo se o status mudar
  const idade = Date.now() - new Date(m.utcDate).getTime();
  if (idade < -30 * 60e3 || idade > 5 * 3600e3) return [];

  const lista: Aviso[] = [];
  const tag = `jogo-${m.id}`;
  const sc = m.score?.fullTime;
  const h = sc?.home ?? null, a = sc?.away ?? null;
  const placar = h != null && a != null
    ? `${nome(m.homeTeam)} ${h} x ${a} ${nome(m.awayTeam)}`
    : `${nome(m.homeTeam)} x ${nome(m.awayTeam)}`;
  const minuto = m.clock ? ` · ${m.clock}` : "";
  const add = (title: string, body: string) => lista.push({ title, body, tag });

  const comecou = !aoVivo(antes.status) && antes.status !== "FINISHED" && aoVivo(m.status);
  if (comecou) add("Começou! ⚪⚫", `${nome(m.homeTeam)} x ${nome(m.awayTeam)}${m.competition?.name ? ` · ${m.competition.name}` : ""}`);

  // Gols: compara com o placar anterior (antes do jogo começar, conta como 0 x 0)
  // (se o vigia perdeu o jogo inteiro, de agendado direto para encerrado, só sai o aviso de fim)
  if (h != null && a != null && (aoVivo(antes.status) || aoVivo(m.status))) {
    const h0 = antes.gols_mandante ?? 0, a0 = antes.gols_visitante ?? 0;
    const lados: [number, number, Time][] = [[h, h0, m.homeTeam], [a, a0, m.awayTeam]];
    for (const [agora, antesGols, time] of lados) {
      for (let i = antesGols; i < agora; i++) {
        add(isGalo(time) ? "⚽ GOOOL DO GALO!" : `Gol do ${nome(time)}`, `${placar}${minuto}`);
      }
    }
    if (h < h0 || a < a0) add("Gol anulado", `${placar}${minuto}`);
  }

  if (antes.status === "IN_PLAY" && m.status === "PAUSED") add("Intervalo", placar);
  if (antes.status === "PAUSED" && m.status === "IN_PLAY") add("Começou o 2º tempo", placar);

  if (antes.status !== "FINISHED" && m.status === "FINISHED" && h != null && a != null) {
    const galoCasa = isGalo(m.homeTeam);
    const nossos = galoCasa ? h : a, deles = galoCasa ? a : h;
    const titulo = nossos > deles ? "Fim de jogo: vitória do Galo! 🐓" : nossos === deles ? "Fim de jogo: empate" : "Fim de jogo: derrota";
    add(titulo, placar);
  }
  return lista;
}

async function enviar(lista: Aviso[]) {
  if (!lista.length) return { enviados: 0, removidos: 0 };
  const { webpush } = await vapid();
  const { data: inscritos } = await db.from("push_inscricoes").select("endpoint, p256dh, auth");
  let enviados = 0;
  const mortos = new Set<string>();
  for (const aviso of lista) {
    const payload = JSON.stringify({ ...aviso, url: SITE });
    await Promise.allSettled((inscritos || []).filter((s) => !mortos.has(s.endpoint)).map(async (s) => {
      try {
        // TTL de 10 min: um aviso de gol que chega muito depois não serve mais
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 600, urgency: "high" },
        );
        enviados++;
      } catch (e) {
        // 404/410: o usuário desinstalou ou bloqueou; apaga a inscrição
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) mortos.add(s.endpoint);
        else console.error("Falha ao enviar", code, (e as Error).message);
      }
    }));
  }
  if (mortos.size) await db.from("push_inscricoes").delete().in("endpoint", [...mortos]);
  return { enviados, removidos: mortos.size };
}

Deno.serve(async (req) => {
  // Só o agendador (que conhece o token guardado no banco) pode chamar
  const token = await lerConfig("vigia_token");
  if (!token || req.headers.get("x-vigia-token") !== token) return new Response("Proibido", { status: 403 });

  try {
    // Aviso de teste para todos os inscritos (chamar com { "teste": true } no corpo)
    const corpo = await req.json().catch(() => ({}));
    // { "teste": "todos" } manda um exemplo de cada tipo de aviso, em sequência
    if (corpo?.teste === "todos") {
      const exemplos: [string, string][] = [
        ["Começou! ⚪⚫", "Atlético-MG x Flamengo · Brasileirão"],
        ["⚽ GOOOL DO GALO!", "Atlético-MG 1 x 0 Flamengo · 12'"],
        ["Gol do Flamengo", "Atlético-MG 1 x 1 Flamengo · 30'"],
        ["Intervalo", "Atlético-MG 1 x 1 Flamengo"],
        ["Começou o 2º tempo", "Atlético-MG 1 x 1 Flamengo"],
        ["⚽ GOOOL DO GALO!", "Atlético-MG 2 x 1 Flamengo · 67'"],
        ["Gol do Flamengo", "Atlético-MG 2 x 2 Flamengo · 80'"],
        ["Gol anulado", "Atlético-MG 2 x 1 Flamengo · 81'"],
        ["Fim de jogo: vitória do Galo! 🐓", "Atlético-MG 2 x 1 Flamengo"],
      ];
      let enviados = 0;
      for (const [i, [title, body]] of exemplos.entries()) {
        // Tags diferentes para todos ficarem na tela (nos jogos de verdade, um substitui o outro)
        enviados += (await enviar([{ title: `${title} (teste)`, body, tag: `teste-${i}` }])).enviados;
        await new Promise((r) => setTimeout(r, 1500));
      }
      return Response.json({ teste: "todos", avisos: exemplos.length, enviados });
    }
    if (corpo?.teste) {
      const r = await enviar([{ title: "⚽ GOOOL DO GALO! (teste)", body: "Atlético-MG 2 x 1 Flamengo · 67'", tag: "teste" }]);
      return Response.json({ teste: true, ...r });
    }

    const { data: estados } = await db.from("push_jogos").select("*");
    const vistos = new Map<string, Estado>((estados || []).map((e: Estado) => [e.id, e]));

    // A lista de jogos pode vir do cache da Vercel; o placar dos jogos ao vivo vem direto da ESPN logo abaixo
    const res = await fetch(API);
    if (!res.ok) throw new Error(`API respondeu ${res.status}`);
    const jogos: Jogo[] = (await res.json()).matches || [];

    // Se a ESPN falhar num jogo ao vivo, ele fica de fora desta rodada: o placar do cache
    // pode estar atrasado e geraria um "gol anulado" falso
    const pular = new Set<string>();
    await Promise.all(jogos.map(async (m) => {
      if (!m?.id || !precisaAoVivo(m, vistos.get(m.id))) return;
      const vivo = await placarAoVivo(m);
      if (vivo) Object.assign(m, vivo);
      else pular.add(m.id);
    }));

    const lista: Aviso[] = [];
    const novos: Estado[] = [];
    const mudados: { antes: Estado; novo: Estado; avisos: Aviso[] }[] = [];
    for (const m of jogos) {
      if (!m?.id || !m.status || pular.has(m.id)) continue;
      const sc = m.score?.fullTime;
      const novo: Estado = {
        id: m.id, status: m.status,
        gols_mandante: sc?.home ?? null, gols_visitante: sc?.away ?? null,
        data_jogo: m.utcDate || null,
      };
      const antes = vistos.get(m.id);
      if (!antes) { novos.push(novo); continue; }
      if (antes.status !== novo.status || antes.gols_mandante !== novo.gols_mandante ||
          antes.gols_visitante !== novo.gols_visitante || antes.data_jogo?.slice(0, 16) !== novo.data_jogo?.slice(0, 16)) {
        mudados.push({ antes, novo, avisos: avisos(m, antes) });
      }
    }
    const agoraIso = new Date().toISOString();
    if (novos.length) {
      const { error } = await db.from("push_jogos").upsert(novos.map((e) => ({ ...e, atualizado_em: agoraIso })));
      if (error) throw error;
    }
    // Grava o estado antes de enviar: se o envio falhar no meio, o mesmo aviso não sai duas vezes.
    // A gravação só vale se o estado ainda for o que esta rodada leu: com o vigia a cada 15 s,
    // duas rodadas podem se sobrepor, e só a primeira que gravar manda o aviso.
    const igual = (q: any, col: string, v: string | number | null) => v == null ? q.is(col, null) : q.eq(col, v);
    for (const { antes, novo, avisos: lst } of mudados) {
      let q = db.from("push_jogos").update({ ...novo, atualizado_em: agoraIso }).eq("id", antes.id);
      q = igual(q, "status", antes.status);
      q = igual(q, "gols_mandante", antes.gols_mandante);
      q = igual(q, "gols_visitante", antes.gols_visitante);
      const { data, error } = await q.select("id");
      if (error) throw error;
      if (data?.length) lista.push(...lst);
    }
    const r = await enviar(lista);
    return Response.json({ jogos: jogos.length, mudados: mudados.length + novos.length, avisos: lista.map((a) => a.title), ...r });
  } catch (e) {
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
});
