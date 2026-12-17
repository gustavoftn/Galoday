// Vigia dos jogos do Galo: chamado pelo pg_cron a cada minuto.
// Lê os jogos na API do site (ESPN), compara com o que viu na última vez
// e manda um aviso a todos os inscritos quando algo muda:
// início, gol (do Galo ou do adversário), gol anulado, intervalo, 2º tempo e fim.
import { db, lerConfig, vapid } from "../_shared/push.ts";

const API = "https://galoday.vercel.app/api/football";
const SITE = "https://galoday.vercel.app/";

type Time = { name?: string; shortName?: string };
type Jogo = {
  id: string; utcDate: string; status: string; clock?: string | null;
  homeTeam: Time; awayTeam: Time; competition?: { name?: string };
  score?: { fullTime?: { home: number | null; away: number | null } };
};
type Estado = { id: string; status: string; gols_mandante: number | null; gols_visitante: number | null; data_jogo: string | null };
type Aviso = { title: string; body: string; tag: string };

const normal = (s = "") => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const isGalo = (t: Time) => /atletico[\s-]*(mg|mineiro)/.test(normal(t?.name || t?.shortName));
const nome = (t: Time) => t?.shortName || t?.name || "?";
const aoVivo = (s: string) => s === "IN_PLAY" || s === "PAUSED";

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
    if (corpo?.teste) {
      const r = await enviar([{ title: "⚽ GOOOL DO GALO! (teste)", body: "Atlético-MG 2 x 1 Flamengo · 67'", tag: "teste" }]);
      return Response.json({ teste: true, ...r });
    }

    const { data: estados } = await db.from("push_jogos").select("*");
    const vistos = new Map<string, Estado>((estados || []).map((e: Estado) => [e.id, e]));

    // Perto de um jogo, pula o cache da Vercel para pegar o placar mais novo
    const agora = Date.now();
    const perto = [...vistos.values()].some((e) =>
      aoVivo(e.status) ||
      (e.status !== "FINISHED" && e.data_jogo && Math.abs(new Date(e.data_jogo).getTime() - agora) < 3 * 3600e3)
    );
    const res = await fetch(perto ? `${API}?vigia=${agora}` : API);
    if (!res.ok) throw new Error(`API respondeu ${res.status}`);
    const jogos: Jogo[] = (await res.json()).matches || [];

    const lista: Aviso[] = [];
    const mudados: Estado[] = [];
    for (const m of jogos) {
      if (!m?.id || !m.status) continue;
      const sc = m.score?.fullTime;
      const novo: Estado = {
        id: m.id, status: m.status,
        gols_mandante: sc?.home ?? null, gols_visitante: sc?.away ?? null,
        data_jogo: m.utcDate || null,
      };
      const antes = vistos.get(m.id);
      if (antes) lista.push(...avisos(m, antes));
      if (!antes || antes.status !== novo.status || antes.gols_mandante !== novo.gols_mandante ||
          antes.gols_visitante !== novo.gols_visitante || antes.data_jogo?.slice(0, 16) !== novo.data_jogo?.slice(0, 16)) {
        mudados.push(novo);
      }
    }
    // Grava o estado antes de enviar: se o envio falhar no meio, o mesmo aviso não sai duas vezes
    if (mudados.length) {
      const { error } = await db.from("push_jogos").upsert(mudados.map((e) => ({ ...e, atualizado_em: new Date().toISOString() })));
      if (error) throw error;
    }
    const r = await enviar(lista);
    return Response.json({ jogos: jogos.length, mudados: mudados.length, avisos: lista.map((a) => a.title), ...r });
  } catch (e) {
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
});
