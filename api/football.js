const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";

const LIGAS = [
  { nome: "Brasileirão Série A", sigla: "BRA", codigo: "bra.1" },
  { nome: "Copa do Brasil", sigla: "CDB", codigo: "bra.copa_do_brazil" },
  { nome: "Copa Libertadores", sigla: "LIB", codigo: "conmebol.libertadores" },
  { nome: "Copa Sul-Americana", sigla: "SUL", codigo: "conmebol.sudamericana" },
  { nome: "Campeonato Mineiro", sigla: "MIN", codigo: "bra.camp.mineiro" },
];

// Categorias de base. A ESPN trata cada uma como um clube à parte, com ID próprio.
// Os jogos vão no campo "outros" da resposta, separados de "matches" (time principal), que alimenta
// também os avisos no celular e a agenda. A ESPN não publica o futebol feminino do Galo.
const LIGAS_BASE = [
  { nome: "Copinha Sub-20", sigla: "COP20", codigo: "bra.saopaulo_youth_cup", time: "18517", faixa: "Sub-20" },
  { nome: "Brasileirão Sub-20", sigla: "BRA20", codigo: "bra.brasileiro_u20", time: "18517", faixa: "Sub-20" },
  { nome: "Copa do Brasil Sub-20", sigla: "CDB20", codigo: "bra.copa_do_brazil_u20", time: "18517", faixa: "Sub-20" },
  { nome: "Copa do Brasil Sub-17", sigla: "CDB17", codigo: "bra.copa_do_brazil_u17", time: "18856", faixa: "Sub-17" },
];

const norm = (s) =>
  String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const ehGalo = (t) =>
  [t?.displayName, t?.shortDisplayName, t?.name, t?.location].some((n) =>
    /atletico[\s-]*(mg|mineiro)/.test(norm(n))
  );

async function getJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// Sem temporada, a ESPN devolve a que ela considera atual (a anterior continua "atual"
// até o campeonato novo começar). Devolve { temporada, tabela }.
async function getStandings(temporada) {
  try {
    const q = temporada ? `?season=${temporada}` : "";
    let data;
    try {
      data = await getJson(`https://site.web.api.espn.com/apis/v2/sports/soccer/bra.1/standings${q}`);
    } catch (_) {
      data = await getJson(`${BASE}/bra.1/standings${q}`);
    }
    const ano = Number(data.children?.[0]?.standings?.season || data.standings?.season || data.season?.year) || temporada || null;

    const entries =
      data.children?.[0]?.standings?.entries ||
      data.children?.flatMap((child) => child.standings?.entries || []) ||
      data.standings?.entries ||
      [];

    const standings = entries.map((entry) => {
      const stats = Object.fromEntries(
        (entry.stats || []).map((stat) => [stat.name || stat.abbreviation, stat.value])
      );

      const team = entry.team || {};

      return {
        id: team.id ? String(team.id) : null,
        rank: entry.stats?.find((stat) => stat.name === "rank")?.value || entry.rank || null,
        name: team.displayName || team.name || "",
        shortName: team.shortDisplayName || team.shortName || team.abbreviation || "",
        crest: logo(team),
        points: Number(stats.points ?? stats.PTS ?? 0),
        played: Number(stats.gamesPlayed ?? stats.played ?? stats.P ?? 0),
        wins: Number(stats.wins ?? stats.W ?? 0),
        draws: Number(stats.ties ?? stats.draws ?? stats.D ?? 0),
        losses: Number(stats.losses ?? stats.L ?? 0),
        goalsFor: Number(stats.pointsFor ?? stats.goalsFor ?? stats["points-for"] ?? 0),
        goalsAgainst: Number(stats.pointsAgainst ?? stats.goalsAgainst ?? stats["points-against"] ?? 0),
        goalDifference: Number(stats.pointDifferential ?? stats.goalDifference ?? stats["points-differential"] ?? 0),
      };
    }).filter((club) => club.name);

    standings.sort((a, b) => (a.rank || 999) - (b.rank || 999));
    return { temporada: ano, tabela: standings };
  } catch (error) {
    return { temporada: temporada || null, tabela: [] };
  }
}

function mapStatus(tipo) {
  const mapa = {
    STATUS_SCHEDULED: "TIMED",
    STATUS_IN_PROGRESS: "IN_PLAY",
    STATUS_FIRST_HALF: "IN_PLAY",
    STATUS_SECOND_HALF: "IN_PLAY",
    STATUS_EXTRA_TIME: "IN_PLAY",
    STATUS_HALFTIME: "PAUSED",
    STATUS_FINAL: "FINISHED",
    STATUS_FULL_TIME: "FINISHED",
    STATUS_FINAL_AET: "FINISHED",
    STATUS_FINAL_PEN: "FINISHED",
    STATUS_POSTPONED: "POSTPONED",
    STATUS_SUSPENDED: "SUSPENDED",
    STATUS_CANCELED: "CANCELLED",
    STATUS_ABANDONED: "CANCELLED",
  };

  if (mapa[tipo?.name]) return mapa[tipo.name];
  if (tipo?.state === "post") return "FINISHED";
  if (tipo?.state === "in") return "IN_PLAY";

  return "SCHEDULED";
}

// O placar pode vir como número, texto ou objeto { value, displayValue }
function lerGols(score) {
  if (score == null) return null;

  const v = typeof score === "object"
    ? score.value ?? score.displayValue
    : score;

  const n = Number(v);

  return Number.isFinite(n) ? n : null;
}

const logo = (t) => t?.logo || t?.logos?.[0]?.href || null;

// trim: a ESPN às vezes manda nomes com espaço sobrando (ex.: "Boca ")
const time = (c) => ({
  name: c?.team?.displayName?.trim(),
  shortName: (c?.team?.shortDisplayName || c?.team?.displayName)?.trim(),
  crest: logo(c?.team),
});

// Agenda (jogos passados e futuros) de um time em uma competição
async function getAgenda(liga, teamId) {
  const base = `${BASE}/${liga.codigo}/teams/${teamId}/schedule`;

  const [passados, futuros] = await Promise.allSettled([
    getJson(base),
    getJson(`${base}?fixture=true`),
  ]);

  if (passados.status === "rejected" && futuros.status === "rejected") {
    throw passados.reason;
  }

  const eventos = [
    ...(passados.status === "fulfilled" ? passados.value.events || [] : []),
    ...(futuros.status === "fulfilled" ? futuros.value.events || [] : []),
  ];

  return eventos.map((event) => {
    const competition = event.competitions?.[0] || {};
    const home = competition.competitors?.find((c) => c.homeAway === "home");
    const away = competition.competitors?.find((c) => c.homeAway === "away");
    const status = mapStatus(competition.status?.type || event.status?.type);
    // Placar também durante o jogo (ao vivo e intervalo), não só no fim
    const temPlacar = ["FINISHED", "IN_PLAY", "PAUSED"].includes(status);

    return {
      id: `${liga.sigla}-${event.id}`,
      eventId: String(event.id),
      liga: liga.codigo,
      utcDate: event.date || competition.date,
      status,
      homeTeam: time(home),
      awayTeam: time(away),
      competition: { name: liga.nome, code: liga.sigla },
      venue: competition.venue?.fullName || "Estádio a confirmar",
      // Minuto do jogo em andamento, ex.: "67'"
      clock: status === "IN_PLAY" ? (competition.status?.displayClock || event.status?.displayClock || null) : null,
      score: {
        fullTime: {
          home: temPlacar ? lerGols(home?.score) : null,
          away: temPlacar ? lerGols(away?.score) : null
        }
      },
      source: "espn"
    };
  });
}

// "Atlético MG U20" vira "Atlético-MG" e "Avaí U17" vira "Avaí": a faixa de idade já aparece à parte
function timeDaBase(t, crest) {
  if (ehGalo(t)) return { name: "Atlético-MG", shortName: "Atlético-MG", crest };
  const semFaixa = (n) => n?.replace(/\s+[SU]-?\d{2}$/i, "");
  return { ...t, name: semFaixa(t.name), shortName: semFaixa(t.shortName) };
}

// Jogos da base. Uma competição que falhar só fica de fora: nunca derruba o resto do site.
async function getBase() {
  const resultados = await Promise.allSettled(LIGAS_BASE.map((liga) => getAgenda(liga, liga.time)));
  const unicos = new Map();
  const avisos = [];
  resultados.forEach((r, i) => {
    const liga = LIGAS_BASE[i];
    if (r.status === "rejected") {
      avisos.push(`${liga.nome}: ${r.reason?.message || "Erro ao buscar agenda"}`);
      return;
    }
    r.value.forEach((m) => unicos.set(m.id, { ...m, time: "base", faixa: liga.faixa }));
  });
  return { jogos: [...unicos.values()], avisos };
}

// Rodada atual do Brasileirão (todos os jogos, não só os do Galo), para o simulador.
// Sem filtro de data, a ESPN devolve a rodada em andamento ou a próxima.
// Na virada do ano ela ainda devolve a última rodada do ano anterior; com "ano", pega os
// jogos daquele ano e fica com a primeira rodada ainda não jogada (jogos até 4 dias depois do primeiro).
async function getRodada(ano) {
  try {
    const data = await getJson(`${BASE}/bra.1/scoreboard${ano ? `?dates=${ano}` : ""}`);
    let eventos = data.events || [];
    if (ano) {
      const abertos = eventos.filter((e) => (e.competitions?.[0]?.status?.type || e.status?.type)?.state === "pre");
      const inicio = Math.min(...abertos.map((e) => Date.parse(e.date)));
      eventos = Number.isFinite(inicio) ? abertos.filter((e) => Date.parse(e.date) - inicio < 4 * 864e5) : [];
    }
    return eventos.map((event) => {
      const competition = event.competitions?.[0] || {};
      const home = competition.competitors?.find((c) => c.homeAway === "home");
      const away = competition.competitors?.find((c) => c.homeAway === "away");
      const status = mapStatus(competition.status?.type || event.status?.type);
      const temPlacar = ["FINISHED", "IN_PLAY", "PAUSED"].includes(status);
      return {
        id: String(event.id),
        utcDate: event.date || competition.date,
        status,
        home: { id: home?.team?.id ? String(home.team.id) : null, ...time(home) },
        away: { id: away?.team?.id ? String(away.team.id) : null, ...time(away) },
        score: {
          home: temPlacar ? lerGols(home?.score) : null,
          away: temPlacar ? lerGols(away?.score) : null,
        },
      };
    }).sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
  } catch (error) {
    return [];
  }
}

module.exports = async function handler(req, res) {
  const errors = [];
  const avisos = [];

  let matches = [];
  let crest = null;
  let teamId = null;
  let standings = [];
  let rodada = [];
  let temporada = null;
  let anterior = null;
  // Classificação e rodada não dependem do ID do Galo: começam já, em paralelo com o resto
  const extras = Promise.all([getStandings(), getRodada()]);
  const base = getBase();

  try {
    // 1) Descobre o ID do Atlético-MG na ESPN
    const lista = await getJson(`${BASE}/bra.1/teams`);
    const times = (lista.sports?.[0]?.leagues?.[0]?.teams || [])
      .map((t) => t.team);

    const galo = times.find(ehGalo);

    if (!galo) {
      throw new Error("Atlético-MG não encontrado na lista de times da ESPN");
    }

    teamId = galo.id;
    crest = logo(galo);

    // 2) Agenda do Galo em cada competição
    const resultados = await Promise.allSettled(
      LIGAS.map((liga) => getAgenda(liga, teamId))
    );

    resultados.forEach((resultado, index) => {
      if (resultado.status === "fulfilled") {
        matches.push(...resultado.value);
      } else {
        const msg = `${LIGAS[index].nome}: ${resultado.reason?.message || "Erro ao buscar agenda"}`;
        // O Galo pode não disputar uma competição neste ano: só o Brasileirão é erro de verdade
        (index === 0 ? errors : avisos).push(msg);
      }
    });

    let tabelaEspn;
    [tabelaEspn, rodada] = await extras;
    standings = tabelaEspn.tabela;
    temporada = tabelaEspn.temporada;

    // Temporada nova: se a tabela da ESPN já terminou (todos com 38 jogos) e o Galo já tem
    // jogo do Brasileirão marcado num ano seguinte, passa a mostrar a tabela e a rodada desse ano.
    // A tabela final da temporada anterior vai junto, para quem quiser consultar.
    const encerrada = standings.length > 0 && standings.every((c) => c.played >= 38);
    const proximoBra = matches
      .filter((m) => m.competition.code === "BRA" && !["FINISHED", "CANCELLED", "POSTPONED"].includes(m.status))
      .sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate))[0];
    const anoNovo = proximoBra ? new Date(proximoBra.utcDate).getUTCFullYear() : null;
    if (encerrada && temporada && anoNovo > temporada) {
      const [nova, rodadaNova] = await Promise.all([getStandings(anoNovo), getRodada(anoNovo)]);
      if (nova.tabela.length) {
        anterior = { temporada, standings };
        temporada = anoNovo;
        standings = nova.tabela;
        if (rodadaNova.length) rodada = rodadaNova;
      }
    }

    const daBase = await base;
    const outros = daBase.jogos
      .map((m) => ({ ...m, homeTeam: timeDaBase(m.homeTeam, crest), awayTeam: timeDaBase(m.awayTeam, crest) }))
      .sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
    avisos.push(...daBase.avisos);

    // 3) Remove jogos duplicados
    const unique = new Map();

    matches.forEach((match) => {
      unique.set(
        `${match.competition.code}-${match.eventId}`,
        match
      );
    });

    matches = [...unique.values()].sort(
      (a, b) => new Date(a.utcDate) - new Date(b.utcDate)
    );

    // 4) Retorna os dados
    // Com jogo em andamento, o cache dura 30 s para o placar ao vivo; fora disso, 5 min
    const aoVivo = [...matches, ...outros].some((m) => m.status === "IN_PLAY" || m.status === "PAUSED");
    res.setHeader("Cache-Control", aoVivo
      ? "s-maxage=30, stale-while-revalidate=30"
      : "s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json({
      success: true,
      team: {
        id: teamId,
        name: galo.displayName || galo.name,
        crest
      },
      crest,
      teamId,
      matches,
      // Jogos da base (Sub-20 e Sub-17)
      outros,
      temporada,
      standings,
      // Tabela final do ano anterior, só enquanto a temporada nova não termina de começar
      anterior,
      rodada,
      errors,
      avisos
    });

  } catch (error) {
    let tabelaEspn;
    [tabelaEspn, rodada] = await extras;
    standings = tabelaEspn.tabela;
    temporada = tabelaEspn.temporada;
    return res.status(500).json({
      success: false,
      error: error.message || "Erro ao carregar dados do futebol",
      matches,
      temporada,
      standings,
      rodada,
      errors,
      avisos
    });
  }
};