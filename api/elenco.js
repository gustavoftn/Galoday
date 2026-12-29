const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";

// ID do Atlético-MG na ESPN (o mesmo em todas as competições)
const GALO_ID = "7632";

// A ordem importa: a lista de jogadores sai da primeira competição que tiver elenco.
// As continentais ficam só nas estatísticas, porque a ESPN devolve nelas um elenco
// provisório antes de o ano começar.
const LIGAS = ["bra.1", "bra.copa_do_brazil", "bra.camp.mineiro", "conmebol.libertadores", "conmebol.sudamericana"];
const LIGAS_DO_ELENCO = 3;

async function getJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

function lerStats(atleta) {
  const lista = (atleta.statistics?.splits?.categories || []).flatMap((c) => c.stats || []);
  const s = Object.fromEntries(lista.map((x) => [x.name, Number(x.value) || 0]));
  return {
    jogos: s.appearances || 0,
    gols: s.totalGoals || 0,
    assistencias: s.goalAssists || 0,
    amarelos: s.yellowCards || 0,
    vermelhos: s.redCards || 0,
    golsSofridos: s.goalsConceded || 0,
    defesas: s.saves || 0,
  };
}

// Até dez/2026 a ESPN mandava este campo sempre vazio no futebol; se passar a preencher, já aparece
function lerLesao(atleta) {
  const l = atleta.injuries?.[0];
  return l ? { retorno: l.details?.returnDate || null } : null;
}

// Elenco de um ano, com as estatísticas somadas de todas as competições; null se a ESPN ainda não publicou
async function getElenco(ano) {
  const respostas = await Promise.allSettled(
    LIGAS.map((liga) => getJson(`${BASE}/${liga}/teams/${GALO_ID}/roster?season=${ano}`))
  );
  if (respostas.every((r) => r.status === "rejected")) throw respostas[0].reason;

  const porLiga = respostas.map((r) => (r.status === "fulfilled" && r.value.athletes) || []);
  const base = porLiga.slice(0, LIGAS_DO_ELENCO).find((l) => l.length);
  // Sem elenco por falha da ESPN é erro, e não "ainda não publicou"
  if (!base) {
    const falha = respostas.slice(0, LIGAS_DO_ELENCO).find((r) => r.status === "rejected");
    if (falha) throw falha.reason;
    return null;
  }

  const jogadores = new Map(base.map((a) => [String(a.id), {
    id: String(a.id),
    nome: (a.displayName || a.fullName || "").trim(),
    numero: a.jersey != null ? String(a.jersey) : null,
    posicao: a.position?.abbreviation || null,
    idade: a.age ?? null,
    pais: a.citizenship || null,
    bandeira: a.flag?.href || null,
    lesao: null,
    stats: lerStats({}),
  }]));

  porLiga.flat().forEach((a) => {
    const j = jogadores.get(String(a.id));
    if (!j) return;
    const s = lerStats(a);
    Object.keys(s).forEach((k) => { j.stats[k] += s[k]; });
    j.lesao = j.lesao || lerLesao(a);
  });

  return {
    temporada: ano,
    // Alguma competição falhou: os números podem estar incompletos
    parcial: respostas.some((r) => r.status === "rejected"),
    jogadores: [...jogadores.values()],
  };
}

module.exports = async function handler(req, res) {
  try {
    const ano = Number(new Intl.DateTimeFormat("en", { timeZone: "America/Sao_Paulo", year: "numeric" }).format(new Date()));
    // Na virada do ano a ESPN demora a publicar o elenco novo: até lá, vale o do ano anterior
    const elenco = (await getElenco(ano)) || (await getElenco(ano - 1));
    if (!elenco) throw new Error("A ESPN não devolveu o elenco do Galo");

    res.setHeader("Cache-Control", elenco.parcial
      ? "s-maxage=60"
      : "s-maxage=3600, stale-while-revalidate=86400");
    return res.status(200).json({ success: true, ...elenco });
  } catch (error) {
    return res.status(502).json({ success: false, error: error.message || "Erro ao carregar o elenco" });
  }
};
