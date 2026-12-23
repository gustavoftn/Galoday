// Agenda dos jogos do Galo no formato de calendário (.ics), para assinar no celular ou no computador.
// O app de agenda busca este endereço de tempos em tempos, então mudanças de data e horário
// aparecem sozinhas. Os jogos vêm da mesma fonte do site (api/football.js) mais o cadastro manual.
const football = require("./football.js");

const SUPABASE_URL = "https://pxjgybtipdgxamchzpbh.supabase.co";
// Chave publicável (a mesma do js/script.js); a proteção dos dados é feita pelas políticas RLS
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_fK6QyLga4HbsRg104vg_Iw_6UCsXXbB";

// Chama o handler de api/football.js sem passar pela rede e devolve o JSON que ele responderia
function jogosDaEspn() {
  return new Promise((resolve) => {
    const res = {
      setHeader() {},
      status() { return this; },
      json(body) { resolve(body?.matches || []); },
    };
    Promise.resolve(football({ query: {} }, res)).catch(() => resolve([]));
  });
}

async function jogosCadastrados() {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/jogos_manuais?select=*&order=data.asc`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` },
    });
    if (!r.ok) return [];
    const rows = await r.json();
    return (Array.isArray(rows) ? rows : []).map((row) => {
      const hora = row.horario ? String(row.horario).slice(0, 5) : "12:00";
      return {
        id: `manual-${row.id}`,
        utcDate: new Date(`${row.data}T${hora}:00-03:00`).toISOString(),
        homeTeam: { shortName: row.mandante },
        awayTeam: { shortName: row.visitante },
        competition: { name: row.competicao || "" },
        venue: row.estadio || "",
        broadcasts: row.transmissao ? String(row.transmissao).split(",").map((s) => s.trim()).filter(Boolean) : [],
        status: String(row.status || "").toLowerCase(),
      };
    });
  } catch (_) {
    return [];
  }
}

// A agenda é só do time principal: jogos da base e do feminino cadastrados à mão ficam de fora
// (mesma regra de timeDoCadastro em js/script.js)
const ehDoPrincipal = (m) =>
  !/femin|\bsub[\s-]?\d{2}\b|copinha|copa sao paulo/.test(
    [m.competition?.name, m.homeTeam?.shortName, m.awayTeam?.shortName].join(" ")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());

const dataBrasilia = (iso) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
const nome = (t) => (t?.shortName || t?.name || "A definir").trim();
const icsDate = (iso) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (v) => String(v ?? "").replace(/\\/g, "\\\\").replace(/[,;]/g, (m) => "\\" + m).replace(/\n/g, "\\n");

// Linhas de .ics não podem passar de 75 bytes: as maiores continuam na linha seguinte com um espaço
function dobra(linha) {
  const partes = [];
  let atual = "";
  for (const ch of linha) {
    if (Buffer.byteLength(atual + ch) > (partes.length ? 74 : 75)) { partes.push(atual); atual = ""; }
    atual += ch;
  }
  partes.push(atual);
  return partes.join("\r\n ");
}

module.exports = async function handler(req, res) {
  const [espn, manuais] = await Promise.all([jogosDaEspn(), jogosCadastrados()]);

  // Jogo cadastrado só entra se a ESPN não tiver jogo do Galo no mesmo dia (o Galo joga no máximo uma vez por dia)
  const diasEspn = new Set(espn.map((m) => dataBrasilia(m.utcDate)));
  const jogos = [...espn, ...manuais.filter((m) => ehDoPrincipal(m) && !diasEspn.has(dataBrasilia(m.utcDate)))]
    .filter((m) => m.utcDate && !["CANCELLED", "cancelado"].includes(m.status))
    .sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));

  const agora = icsDate(new Date().toISOString());
  const linhas = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Galo Day//Calendario do Galo//PT-BR",
    "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Jogos do Galo", "X-WR-TIMEZONE:America/Sao_Paulo",
    // Pede ao app de agenda para buscar de novo a cada 6 horas
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
  ];
  jogos.forEach((m) => {
    const s = m.score?.fullTime;
    const placar = m.status === "FINISHED" && s?.home != null && s?.away != null ? ` ${s.home} x ${s.away} ` : " x ";
    const tv = (m.broadcasts || []).join(", ");
    linhas.push(
      "BEGIN:VEVENT",
      `UID:${icsText(m.id)}@galoday`,
      `DTSTAMP:${agora}`,
      `DTSTART:${icsDate(m.utcDate)}`,
      "DURATION:PT2H",
      `SUMMARY:${icsText(`${nome(m.homeTeam)}${placar}${nome(m.awayTeam)}`)}`,
      `LOCATION:${icsText(m.venue || "")}`,
      `DESCRIPTION:${icsText([m.competition?.name, tv ? `Onde assistir: ${tv}` : "", "galoday.vercel.app"].filter(Boolean).join(" - "))}`,
      "END:VEVENT"
    );
  });
  linhas.push("END:VCALENDAR");

  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="jogos-do-galo.ics"');
  res.setHeader("Cache-Control", "s-maxage=1800, stale-while-revalidate=3600");
  return res.status(200).send(linhas.map(dobra).join("\r\n") + "\r\n");
};
