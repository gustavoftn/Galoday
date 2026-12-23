const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";

// Só as competições que o site consulta (mesmas de api/football.js)
const LIGAS_VALIDAS = new Set([
  "bra.1",
  "bra.copa_do_brazil",
  "conmebol.libertadores",
  "conmebol.sudamericana",
  "bra.camp.mineiro",
  "bra.saopaulo_youth_cup",
  "bra.brasileiro_u20",
  "bra.copa_do_brazil_u20",
  "bra.copa_do_brazil_u17",
]);

async function getJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// Lances do jogador (gols, substituições) vêm em p.plays, com o minuto em clock.displayValue
function parsePlays(p) {
  const plays = Array.isArray(p?.plays) ? p.plays : [];
  const minuto = (x) => x?.clock?.displayValue || null;
  return {
    subMinute: minuto(plays.find((x) => x.substitution)),
    // scoringPlay também marca quem deu a assistência (didAssist); só conta quem fez o gol
    goals: plays.filter((x) => x.scoringPlay && !x.didAssist)
      // A ESPN às vezes repete o mesmo lance: um gol por minuto por jogador
      .filter((x, i, arr) => arr.findIndex((y) => minuto(y) === minuto(x) && Boolean(y.ownGoal) === Boolean(x.ownGoal)) === i)
      .map((x) => ({
        minute: minuto(x),
        ownGoal: Boolean(x.ownGoal),
        penalty: Boolean(x.penaltyKick),
      })),
  };
}

function parsePlayer(p) {
  const athlete = p?.athlete || {};
  return {
    ...parsePlays(p),
    id: athlete.id || null,
    name: athlete.displayName || athlete.fullName || athlete.shortName || "—",
    shortName: athlete.shortName || athlete.displayName || "—",
    jersey: p?.jersey != null ? String(p.jersey) : null,
    position: p?.position?.abbreviation || p?.position?.name || null,
    formationPlace: p?.formationPlace != null ? Number(p.formationPlace) : null,
    starter: Boolean(p?.starter),
    subbedIn: typeof p?.subbedIn === "object" ? p.subbedIn?.didSub : Boolean(p?.subbedIn),
    subbedOut: typeof p?.subbedOut === "object" ? p.subbedOut?.didSub : Boolean(p?.subbedOut),
  };
}

function parseRoster(rosterEntry) {
  const team = rosterEntry?.team || {};
  const players = (rosterEntry?.roster || []).map(parsePlayer);
  const starters = players
    .filter((p) => p.starter)
    .sort((a, b) => (a.formationPlace ?? 99) - (b.formationPlace ?? 99));
  const bench = players.filter((p) => !p.starter);

  return {
    teamId: team.id ? String(team.id) : null,
    teamName: team.displayName || team.name || "—",
    formation: rosterEntry?.formation || null,
    starters,
    bench,
  };
}

function parseBroadcasts(data) {
  const list = data?.broadcasts || data?.header?.competitions?.[0]?.broadcasts || [];
  const names = [];
  list.forEach((b) => {
    if (typeof b === "string") names.push(b);
    else if (b?.names) names.push(...b.names);
    else if (b?.media?.shortName) names.push(b.media.shortName);
    else if (b?.type?.shortName) names.push(b.type.shortName);
  });
  return [...new Set(names.filter(Boolean))];
}

module.exports = async function handler(req, res) {
  const event = String(req.query?.event || "").trim();
  const liga = String(req.query?.liga || "bra.1").trim();

  if (!/^\d+$/.test(event)) {
    return res.status(400).json({ error: "Parâmetro event inválido" });
  }
  if (!LIGAS_VALIDAS.has(liga)) {
    return res.status(400).json({ error: "Competição não suportada" });
  }

  try {
    const data = await getJson(`${BASE}/${liga}/summary?event=${encodeURIComponent(event)}`);

    const rosters = (data.rosters || []).map(parseRoster);
    const competition = data.header?.competitions?.[0] || {};
    const venue = competition.venue || data.gameInfo?.venue || {};

    // Gols do jogo, já atribuídos ao time que marcou (gol contra conta para o adversário)
    const goals = [];
    rosters.forEach((r, i) => {
      const outro = rosters[1 - i];
      [...r.starters, ...r.bench].forEach((p) => p.goals.forEach((g) => goals.push({
        teamId: g.ownGoal ? outro?.teamId || null : r.teamId,
        player: p.name,
        minute: g.minute,
        ownGoal: g.ownGoal,
        penalty: g.penalty,
      })));
    });
    const ordemMinuto = (m) => { const [a, b] = String(m || "999").replace(/'/g, "").split("+"); return Number(a) + (Number(b) || 0) / 100; };
    goals.sort((a, b) => ordemMinuto(a.minute) - ordemMinuto(b.minute));

    const lineups = rosters.map((r) => ({
      teamId: r.teamId,
      teamName: r.teamName,
      formation: r.formation,
      starters: r.starters,
      bench: r.bench,
    }));

    res.setHeader("Cache-Control", "s-maxage=120, stale-while-revalidate=300");
    return res.status(200).json({
      success: true,
      eventId: event,
      liga,
      venue: {
        name: venue.fullName || venue.displayName || null,
        city: venue.address?.city || venue.city || null,
      },
      broadcasts: parseBroadcasts(data),
      lineups,
      goals,
      // status bruto para debug eventual
      status: competition.status?.type?.name || data.header?.competitions?.[0]?.status?.type?.name || null,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || "Erro ao carregar detalhes do jogo",
      lineups: [],
      goals: [],
      broadcasts: [],
    });
  }
};
