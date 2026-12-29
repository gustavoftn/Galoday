const API_BASE = "/api/football";
// Supabase: chave publicável. A proteção dos dados é feita pelas políticas RLS.
const SUPABASE_URL = "https://pxjgybtipdgxamchzpbh.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_fK6QyLga4HbsRg104vg_Iw_6UCsXXbB";

const state = {
  matches: [],
  team: null,
  standings: [],
  // Ano da tabela que a API mandou e, na virada da temporada, a tabela final do ano anterior
  temporada: null,
  anterior: null,
  standingsAno: null, // temporada escolhida na Classificação (null = a atual)
  perfAno: null,      // temporada escolhida no Aproveitamento (null = a atual)
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  // Data de hoje em Brasília (toISOString daria a data em UTC, já "amanhã" depois das 21h)
  selectedDate: new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}).format(new Date()),
  view: "calendar",
  competition: "all",
  status: "all"
};

const $ = (s) => document.querySelector(s);

const statusNames = {
  SCHEDULED:"Agendado", TIMED:"Horário definido", IN_PLAY:"Ao vivo", PAUSED:"Intervalo",
  FINISHED:"Finalizado", POSTPONED:"Adiado", SUSPENDED:"Suspenso", CANCELLED:"Cancelado",
  AWARDED:"Resultado atribuído"
};

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const localDateKey = (iso) => {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);
};

const localDate = (iso, opts={day:"2-digit",month:"short"}) =>
  new Date(iso).toLocaleDateString("pt-BR",{...opts,timeZone:"America/Sao_Paulo"});

// Horário no padrão do site: "16h00"
const localTime = (iso) => new Date(iso).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",timeZone:"America/Sao_Paulo"}).replace(":","h");

const matchDate = (m) => localDateKey(m.utcDate);

const visibleMatches = () => state.matches.filter(m => {
  const compOk = state.competition === "all" || m.competition?.code === state.competition;
  const statusOk = state.status === "all" || (state.status === "upcoming" ? !["FINISHED","CANCELLED","POSTPONED","AWARDED"].includes(m.status) : m.status === state.status);
  return compOk && statusOk;
});

async function api(params) {
  const url = `${API_BASE}?${new URLSearchParams(params)}`;
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Falha na API (HTTP ${res.status}).`);
  return data;
}

// Status no cabeçalho: aparece só enquanto carrega ou quando algo falha
function setConnection(text, status="loading"){
  const c=$("#connectionText"); if(c) c.textContent=text;
  const d=$("#connectionDot"); if(d) d.className=`live-dot is-${status}`;
  const box=$("#connection"); if(box){ box.title=text; box.classList.toggle("hidden", status==="ok"); }
}
function normalizeName(v){return String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()}

// ---------- Resultado (vitória / empate / derrota) ----------
const isGalo = (t) => /atletico[\s-]*(mg|mineiro)/.test(normalizeName(t?.name || t?.shortName));
const resultLabel = { win: "Vitória", draw: "Empate", loss: "Derrota" };
const teamName = (t) => t?.shortName || t?.name || "A definir";
const opponentOf = (m) => isGalo(m.homeTeam) ? m.awayTeam : m.homeTeam;
const isLive = (m) => ["IN_PLAY","PAUSED"].includes(m.status);
const isUpcoming = (m, now=Date.now()) => isLive(m) || (new Date(m.utcDate).getTime() >= now - 2*3600e3 && !["FINISHED","CANCELLED","POSTPONED"].includes(m.status));

function resultOf(m){
  if(m.status !== "FINISHED") return null;
  const s = m.score?.fullTime;
  if(s?.home == null || s?.away == null) return null;
  const casa = isGalo(m.homeTeam), fora = isGalo(m.awayTeam);
  if(!casa && !fora) return null;
  if(s.home === s.away) return "draw";
  return (casa ? s.home > s.away : s.away > s.home) ? "win" : "loss";
}

function colorClass(m){
  const r = resultOf(m);
  if(r) return `result-${r}`;
  if(["SCHEDULED","TIMED"].includes(m.status)) return "status-scheduled";
  return "";
}

// ---------- Carregar jogos ----------
async function loadManualMatches(){
  const url = `${SUPABASE_URL}/rest/v1/jogos_manuais?select=*&order=data.asc`;
  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`
    }
  });
  const rows = await res.json().catch(() => []);
  if (!res.ok) throw new Error(rows.message || rows.error || `Falha ao consultar Supabase (HTTP ${res.status}).`);
  return (Array.isArray(rows) ? rows : []).map(row => {
    const time = row.horario ? String(row.horario).slice(0,5) : "12:00";
    const utcDate = new Date(`${row.data}T${time}:00-03:00`).toISOString();
    const competitionName = row.competicao || "Partida cadastrada";
    const competitionCode = `MANUAL-${normalizeName(competitionName).replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").toUpperCase()}`;
    const statusMap = {
      "agendado":"SCHEDULED", "horário definido":"TIMED", "ao vivo":"IN_PLAY",
      "intervalo":"PAUSED", "finalizado":"FINISHED", "adiado":"POSTPONED",
      "suspenso":"SUSPENDED", "cancelado":"CANCELLED"
    };
    const status = statusMap[normalizeName(row.status)] || statusMap[String(row.status||"").toLowerCase()] || "SCHEDULED";
    const hasScore = row.gols_mandante !== null && row.gols_mandante !== undefined &&
      row.gols_visitante !== null && row.gols_visitante !== undefined;
    const broadcasts = row.transmissao ? String(row.transmissao).split(",").map(s=>s.trim()).filter(Boolean) : [];
    return {
      id: `manual-${row.id}`,
      utcDate,
      status,
      homeTeam: { name: row.mandante, shortName: row.mandante },
      awayTeam: { name: row.visitante, shortName: row.visitante },
      competition: { name: competitionName, code: competitionCode, label: competitionName.slice(0,3).toUpperCase() },
      venue: row.estadio || "Estádio a confirmar",
      broadcasts,
      score: { fullTime: { home: hasScore ? row.gols_mandante : null, away: hasScore ? row.gols_visitante : null } },
      source: "supabase"
    };
  });
}

// Mesmo jogo nas duas fontes = mesma data e mesmo adversário (as 4 primeiras letras do nome,
// porque a ESPN e o cadastro escrevem nomes de jeitos diferentes, ex.: "América-MG" e "América Mineiro")
// "atle" fica de fora para não depender de como o Galo foi escrito no cadastro ("Atlético", "Atlético-MG"…).
function matchIdentity(m){
  const adv = [m.homeTeam, m.awayTeam]
    .map(t => normalizeName(t?.name || t?.shortName).replace(/[^a-z]/g,"").slice(0,4))
    .filter(n => n && n !== "atle").sort().join("-");
  return `${matchDate(m)}-${adv}`;
}

async function loadMatches({ silent = false } = {}){
  if(!silent){ setConnection("Carregando partidas…", "loading"); }
  const errors = [];
  let apiMatches = [];
  let manualMatches = [];

  try {
    const data = await api({});
    apiMatches = data.matches || [];
    if (data.errors?.length) errors.push(`ESPN: ${data.errors.join("; ")}`);

    state.team = { name: "Clube Atlético Mineiro", shortName: "Atlético-MG" };
    state.standings = Array.isArray(data.standings) ? data.standings : [];
    state.rodada = Array.isArray(data.rodada) ? data.rodada : [];
    state.temporada = Number(data.temporada) || null;
    state.anterior = data.anterior?.standings?.length ? data.anterior : null;

  } catch(e) {
    errors.push(`ESPN: ${e.message}`);
  }

  try {
    manualMatches = await loadManualMatches();
  } catch(e) {
    errors.push(`Supabase: ${e.message}`);
  }

  const combined = new Map();
  apiMatches.forEach(m => combined.set(matchIdentity(m), m));
  manualMatches.forEach(m => {
    const key = matchIdentity(m);
    const existing = combined.get(key);
    if(!existing){ combined.set(key, m); return; }
    // Se o jogo cadastrado tem transmissão e o da ESPN não, aproveita a do cadastro
    if(m.broadcasts?.length && !existing.broadcasts?.length) existing.broadcasts = m.broadcasts;
  });

  state.matches = [...combined.values()].sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
  state.loaded = true;
  state.loadFailed = errors.length > 0 && !state.matches.length;
  renderAll();

  if(errors.length === 0) setConnection("Dados atualizados", "ok");
  else if(state.matches.length) setConnection("Dados parcialmente carregados", "partial");
  else setConnection("Falha na conexão", "error");
  // Detalhe técnico fica só no console, para depuração
  if(errors.length) console.warn(`Galo Day: ${apiMatches.length} jogos da ESPN, ${manualMatches.length} do Supabase.`, errors);
}

// ---------- Desenho na tela ----------
function renderAll(){
  renderSummary();
  renderCompetitionFilter();
  renderCalendar();
  renderSelectedDay();
  renderList();
  renderStandings();
  renderSimulator();
  renderPerformance();
}


// Posição do Galo no Brasileirão e se a temporada já terminou (todos com 38 jogos)
function galoNaTabela(){
  const list = state.standings || [];
  const g = list.find(c => isGalo({ name: c.name }));
  const encerrado = list.length === 20 && list.every(c => c.played >= 38);
  const naoComecou = list.length > 0 && list.every(c => !c.played);
  return g ? { ...g, pos: Number(g.rank) || list.indexOf(g) + 1, encerrado, naoComecou } : null;
}

// Primeiro jogo do Galo no Brasileirão da temporada atual que ainda não aconteceu
function primeiroJogoBra(){
  const now=Date.now();
  return state.matches.find(m=>m.competition?.code==="BRA" && isUpcoming(m,now)) || null;
}

const anoDe = (m) => Number(localDate(m.utcDate,{year:"numeric"}));

// Botões de temporada: [2027] [2026]
function seasonButtons(box, anos, atual, attr){
  box.classList.toggle("hidden", anos.length < 2);
  box.innerHTML = anos.length < 2 ? "" : anos.map(a =>
    `<button class="view-btn${a===atual?" active":""}" type="button" ${attr}="${a}" aria-pressed="${a===atual}">${a}</button>`).join("");
}

function renderSummary(){
  // Próximo e último jogo ignoram os filtros
  const now=Date.now();
  const next=state.matches.find(m=>isUpcoming(m,now));
  const last=[...state.matches].reverse().find(m=>m.status==="FINISHED" && resultOf(m));
  const teams=$("#nextMatchTeams"), meta=$("#nextMatchMeta"), when=$("#nextMatchWhen");
  const tabela=galoNaTabela();
  const fimDeTemporada=!next && state.loaded && !state.loadFailed && !!tabela?.encerrado;
  teams.classList.toggle("is-message", !next);
  const label=$("#nextMatchLabel"), liveNow=!!next && isLive(next);
  label.textContent=liveNow?"Ao vivo":fimDeTemporada?"Fim de temporada":"Próximo jogo";
  label.classList.toggle("is-live", liveNow);
  when.textContent="";
  // Canhoto do ingresso (data, horário e local) só aparece quando há jogo
  $("#ticket").classList.toggle("has-stub", !!next);
  $("#seasonBtn").classList.toggle("hidden", !fimDeTemporada);
  if(next){
    const live=isLive(next), sc=next.score?.fullTime;
    const temPlacar=live && sc?.home!=null && sc?.away!=null;
    const gol=temPlacar ? checkGoal(next, sc) : null;
    const num=(lado)=>`<span class="score-num${gol?.[lado]?" is-new":""}">${esc(sc[lado])}</span>`;
    const placar=temPlacar ? `${num("home")} x ${num("away")}` : "x";
    teams.innerHTML=`${esc(teamName(next.homeTeam))} ${placar} ${esc(teamName(next.awayTeam))}`;
    if(gol) celebrateGoal(gol.galo);
    meta.textContent=next.competition?.name || "";
    $("#stubDay").textContent=localDate(next.utcDate,{day:"2-digit",month:"short"}).replace(/\.|de /g,"").trim();
    $("#stubWeekday").textContent=localDate(next.utcDate,{weekday:"long"});
    $("#stubTime").textContent=localTime(next.utcDate);
    $("#stubVenue").textContent=next.venue || "A confirmar";
    const tv=(next.broadcasts||[]).join(", ");
    when.textContent=[countdown(next), tv?`Onde assistir: ${tv}`:""].filter(Boolean).join(" · ");
  }else if(state.loadFailed){
    teams.textContent="Não foi possível carregar os jogos";
    meta.textContent="Recarregue a página em alguns minutos.";
  }else if(fimDeTemporada){
    // Entre o último jogo do ano e o primeiro do seguinte: resumo da temporada
    const ano=last ? localDate(last.utcDate,{year:"numeric"}) : "";
    const doAno=state.matches.filter(m=>resultOf(m) && localDate(m.utcDate,{year:"numeric"})===ano);
    const n={win:0,draw:0,loss:0}; doAno.forEach(m=>n[resultOf(m)]++);
    const pct=doAno.length ? Math.round((n.win*3+n.draw)/(doAno.length*3)*100) : 0;
    teams.textContent=`Temporada ${ano} encerrada`;
    meta.textContent=`O Galo terminou o Brasileirão em ${tabela.pos}º lugar, com ${tabela.points} pontos.`;
    when.textContent=doAno.length ? `No ano: ${doAno.length} jogos, ${n.win}V ${n.draw}E ${n.loss}D, ${pct}% de aproveitamento. O próximo jogo aparece aqui assim que for marcado.` : "";
  }else if(state.loaded){
    teams.textContent="Nenhum jogo marcado";
    meta.textContent="Os próximos jogos aparecem aqui assim que forem divulgados.";
  }
  renderLastMatch(state.loadFailed ? null : last);
  renderForm(tabela);
}

// Cartões: últimos 5 resultados e posição no Brasileirão
function renderForm(tabela){
  const dots=$("#formDots"), note=$("#formNote");
  const jogos=state.matches.filter(resultOf).slice(-5);
  if(!jogos.length){
    dots.innerHTML="";
    note.textContent=state.loadFailed ? "Sem dados no momento" : state.loaded ? "Ainda sem jogos finalizados" : "Carregando…";
  }else{
    const n={win:0,draw:0,loss:0};
    dots.innerHTML=jogos.map(m=>{
      const r=resultOf(m), s=m.score.fullTime; n[r]++;
      const jogo=`${teamName(m.homeTeam)} ${s.home} x ${s.away} ${teamName(m.awayTeam)}`;
      const dia=localDate(m.utcDate,{day:"2-digit",month:"2-digit"});
      return `<li class="perf-dot ${r}" title="${esc(`${jogo} · ${dia}`)}"><span aria-hidden="true">${{win:"V",draw:"E",loss:"D"}[r]}</span><span class="sr-only">${esc(`${resultLabel[r]}: ${jogo}, ${dia}`)}</span></li>`;
    }).join("");
    note.textContent=`${n.win} ${n.win===1?"vitória":"vitórias"}, ${n.draw} ${n.draw===1?"empate":"empates"}, ${n.loss} ${n.loss===1?"derrota":"derrotas"}`;
  }
  if(tabela?.naoComecou){
    // Temporada nova ainda sem jogos: a ordem da tabela é só alfabética
    const estreia=primeiroJogoBra();
    $("#tablePos").textContent="—";
    $("#tableNote").textContent=`Brasileirão ${state.temporada||""} começa${estreia?` em ${localDate(estreia.utcDate,{day:"2-digit",month:"2-digit"})}`:" em breve"}`.replace("  "," ");
  }else if(tabela){
    $("#tablePos").textContent=`${tabela.pos}º`;
    $("#tableNote").textContent=`${tabela.points} pontos em ${tabela.played} jogos${tabela.encerrado?", posição final":""}`;
  }else{
    $("#tablePos").textContent="—";
    $("#tableNote").textContent=state.loaded ? "Tabela ainda não publicada" : "Posição na tabela";
  }
}

// ---------- Animação de gol ----------
// Compara o placar com o da atualização anterior (a cada minuto, vindo da ESPN).
// Na primeira vez que o jogo aparece não há com o que comparar, então não comemora.
let placarAnterior=null;
function checkGoal(m, sc){
  const antes=placarAnterior?.id===m.id ? placarAnterior : null;
  placarAnterior={ id:m.id, home:sc.home, away:sc.away };
  if(!antes) return null;
  const home=sc.home>antes.home, away=sc.away>antes.away;
  if(!home && !away) return null;
  const galo=(home && isGalo(m.homeTeam)) || (away && isGalo(m.awayTeam));
  return { home, away, galo };
}

function celebrateGoal(doGalo){
  const ticket=$("#ticket");
  ticket.querySelector(".goal-burst")?.remove();
  ticket.classList.remove("goal-galo","goal-rival");
  void ticket.offsetWidth; // reinicia a animação se vier outro gol em seguida
  ticket.classList.add(doGalo ? "goal-galo" : "goal-rival");
  setTimeout(()=>ticket.classList.remove("goal-galo","goal-rival"), 2600);
  if(!doGalo) return;
  const burst=document.createElement("div");
  burst.className="goal-burst";
  burst.setAttribute("role","status");
  // "GALO" em preto e branco, letra por letra
  const galo=[..."GALO"].map((l,i)=>`<b class="${i%2?"branca":"preta"}">${l}</b>`).join("");
  burst.innerHTML=`<span>GOOOL!</span><small aria-label="do Galo">do ${galo}</small>`;
  ticket.appendChild(burst);
  setTimeout(()=>burst.remove(), 2600);
  if(!matchMedia("(prefers-reduced-motion: reduce)").matches) navigator.vibrate?.([120,60,120]);
}

// "Hoje às 16h00", "Amanhã às 21h30", "Em 3 dias", "Ao vivo agora"
function countdown(m){
  if(m.status==="PAUSED") return "Intervalo";
  if(m.status==="IN_PLAY") return m.clock ? `Ao vivo, ${m.clock}` : "Ao vivo agora";
  const hora=localTime(m.utcDate);
  const dayMs=864e5, key=k=>Date.parse(`${k}T12:00:00Z`);
  const days=Math.round((key(matchDate(m))-key(localDateKey(new Date().toISOString())))/dayMs);
  if(days<=0) return `Hoje às ${hora}`;
  if(days===1) return `Amanhã às ${hora}`;
  const dia=localDate(m.utcDate,{weekday:"short"}).replace(".","");
  return `Em ${days} dias · ${dia}, ${hora}`;
}

function renderLastMatch(last){
  const box=$("#lastMatch"); if(!box) return;
  if(!last){box.classList.add("hidden");return}
  const s=last.score.fullTime, r=resultOf(last);
  box.innerHTML=`Último jogo: ${esc(teamName(last.homeTeam))} ${s.home} x ${s.away} ${esc(teamName(last.awayTeam))} <span class="result-badge ${r}">${resultLabel[r]}</span>`;
  box.classList.remove("hidden");
}

function renderCompetitionFilter(){
  const select=$("#competitionFilter"), old=state.competition;
  const comps=[...new Map(state.matches.filter(m=>m.competition).map(m=>[m.competition.code||m.competition.name,m.competition])).entries()];
  select.innerHTML='<option value="all">Todas as competições</option>'+comps.map(([key,c])=>`<option value="${esc(key)}">${esc(c.name)}</option>`).join("");
  select.value=[...select.options].some(o=>o.value===old)?old:"all";state.competition=select.value;
}

// Calendário: sempre abre no mês de hoje; cada dia com jogo mostra o adversário e o placar ou horário
const keyOf = (d) => [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
const sigla = (t) => normalizeName(teamName(t)).replace(/[^a-z]/g,"").slice(0,3).toUpperCase() || "?";
// Os escudos da ESPN vêm com 500 px; o "combiner" da ESPN devolve a imagem já reduzida.
// Se a versão reduzida falhar, a imagem volta para o endereço original.
function crestImg(url, size = 64, cls = ""){
  if(!url) return "";
  const m = String(url).match(/^https:\/\/a\.espncdn\.com(\/i\/teamlogos\/[\w\/.-]+\.png)$/);
  const src = m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${size}&h=${size}` : url;
  const volta = m ? ` onerror="this.onerror=null;this.src='${esc(url)}'"` : "";
  return `<img${cls ? ` class="${cls}"` : ""} src="${esc(src)}" alt="" loading="lazy"${volta}>`;
}
function crestHtml(t, cls){
  const src = t?.crest || (isGalo(t) ? "img/escudo.png" : "");
  return src
    ? crestImg(src, 64, cls)
    : `<span class="${cls} is-text" aria-hidden="true">${esc(sigla(t))}</span>`;
}
function placarOuHora(m){
  const s = m.score?.fullTime;
  return s?.home != null && s?.away != null ? `${s.home} x ${s.away}` : localTime(m.utcDate);
}

function renderCalendar(){
  const y=state.month.getFullYear(),m=state.month.getMonth();
  const titulo=state.month.toLocaleDateString("pt-BR",{month:"long",year:"numeric"});
  $("#monthTitle").textContent=titulo.charAt(0).toUpperCase()+titulo.slice(1);
  const first=new Date(y,m,1), offset=(first.getDay()+6)%7, start=new Date(y,m,1-offset);
  const byDate=new Map();
  visibleMatches().forEach(g=>{const k=matchDate(g);if(!byDate.has(k))byDate.set(k,[]);byDate.get(k).push(g)});
  const today=localDateKey(new Date().toISOString());
  const rows = (offset + new Date(y,m+1,0).getDate()) > 35 ? 42 : 35;
  let html="";
  for(let i=0;i<rows;i++){
    const d=new Date(start);d.setDate(start.getDate()+i);
    const key=keyOf(d), games=byDate.get(key)||[], g=games[0];
    const classes=["calendar-day",d.getMonth()!==m?"outside":"",key===today?"today":"",key===state.selectedDate?"selected":"",g?"has-match":"",g?colorClass(g):""].filter(Boolean).join(" ");
    const desc = games.map(x=>`${teamName(x.homeTeam)} x ${teamName(x.awayTeam)}, ${placarOuHora(x)}${resultOf(x)?", "+resultLabel[resultOf(x)]:""}`).join("; ");
    const label = `${d.toLocaleDateString("pt-BR",{day:"numeric",month:"long"})}${desc?": "+desc:", sem jogo"}`;
    const jogo = g ? `<span class="cal-game">${crestHtml(opponentOf(g),"cal-crest")}<span class="cal-info"><span class="cal-opp">${esc(teamName(opponentOf(g)))}</span><span class="cal-score">${esc(placarOuHora(g))}</span></span></span>${games.length>1?`<span class="cal-more">+${games.length-1}</span>`:""}` : "";
    html+=`<button class="${classes}" data-date="${key}" aria-label="${esc(label)}"${key===state.selectedDate?' aria-current="date"':""}><span class="day-number">${d.getDate()}</span>${jogo}</button>`;
  }
  $("#calendarGrid").innerHTML=html;
  $("#calendarGrid").querySelectorAll("[data-date]").forEach(btn=>btn.addEventListener("click",()=>{state.selectedDate=btn.dataset.date;renderCalendar();renderSelectedDay()}));
}

function renderSelectedDay(){
  const d=new Date(`${state.selectedDate}T12:00:00`);
  const t=d.toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long"});
  $("#selectedDateTitle").textContent=t.charAt(0).toUpperCase()+t.slice(1);
  const box=$("#selectedDayMatches");
  const matches=visibleMatches().filter(m=>matchDate(m)===state.selectedDate);
  if(matches.length){box.innerHTML=matches.map(matchCard).join("");return}
  const prox=visibleMatches().filter(m=>matchDate(m)>state.selectedDate).sort((a,b)=>new Date(a.utcDate)-new Date(b.utcDate))[0];
  const ir = prox ? `<button class="day-jump" type="button" data-jump="${esc(matchDate(prox))}"><small>Próximo jogo</small><span>${esc(localDate(prox.utcDate,{day:"numeric",month:"short"}).replace(".",""))} · x ${esc(teamName(opponentOf(prox)))}</span><b aria-hidden="true">→</b></button>` : "";
  box.innerHTML=`<p class="empty-state">Nenhum jogo do Galo nesta data.</p>${ir}`;
}

function matchCard(m){
  const r=resultOf(m), s=m.score?.fullTime, has=s?.home!=null&&s?.away!=null;
  const time=(t)=>`<div class="dm-team${isGalo(t)?" is-galo":""}">${crestHtml(t,"dm-crest")}<span>${esc(teamName(t))}</span></div>`;
  const centro = has ? `<span class="dm-score">${s.home}<i>x</i>${s.away}</span>` : `<span class="dm-score is-time">${esc(localTime(m.utcDate))}</span>`;
  const mando = isGalo(m.homeTeam) ? "Em casa" : isGalo(m.awayTeam) ? "Fora" : "";
  const status = r ? `<span class="result-badge ${r}">${resultLabel[r]}</span>` : `<span class="status-tag">${esc(isUpcoming(m)&&!isLive(m)?countdown(m):(statusNames[m.status]||m.status||"—"))}</span>`;
  const tv=(m.broadcasts||[]).join(", ");
  return `<article class="day-match clickable ${colorClass(m)}" data-match-id="${esc(m.id)}" tabindex="0" title="Ver detalhes do jogo">
    <div class="dm-top"><span class="match-comp">${esc(m.competition?.name||"Competição")}</span>${status}</div>
    <div class="dm-teams">${time(m.homeTeam)}${centro}${time(m.awayTeam)}</div>
    <div class="dm-meta">${esc([m.venue||"Estádio a confirmar", mando].filter(Boolean).join(" · "))}${!r&&tv?`<br>Onde assistir: ${esc(tv)}`:""}</div>
  </article>`;
}

// Lista: abas "Resultados" (mais recente primeiro) e "Próximos", agrupadas por mês
state.listTab = "results";
const capitalizar = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function listRow(m){
  const s = m.score?.fullTime, has = s?.home != null && s?.away != null, r = resultOf(m);
  const dia = localDate(m.utcDate, { day: "2-digit" });
  const mes = localDate(m.utcDate, { month: "short" }).replace(".", "");
  const sem = localDate(m.utcDate, { weekday: "short" }).replace(".", "");
  const time = (t, lado) => {
    const crest = crestImg(t?.crest, 48);
    const nome = `<span>${esc(teamName(t))}</span>`;
    return `<span class="lt ${lado}${isGalo(t) ? " is-galo" : ""}">${lado === "home" ? nome + crest : crest + nome}</span>`;
  };
  const centro = has ? `${s.home}<i>x</i>${s.away}` : esc(localTime(m.utcDate));
  const mando = isGalo(m.homeTeam) ? "Em casa" : isGalo(m.awayTeam) ? "Fora" : "";
  const tv = (m.broadcasts || []).join(", ");
  const meta = [m.competition?.name, m.venue, mando, !r && tv ? `Onde assistir: ${tv}` : ""].filter(Boolean).join(" · ");
  const lado = r
    ? `<span class="result-badge ${r}">${resultLabel[r]}</span>`
    : `<span class="status-tag">${esc(countdown(m))}</span>`;
  return `<article class="list-match clickable ${colorClass(m)}" data-match-id="${esc(m.id)}" tabindex="0">
    <div class="list-date"><strong>${esc(dia)}</strong><small>${esc(mes)} · ${esc(sem)}</small></div>
    <div class="list-body">
      <div class="list-score-line">${time(m.homeTeam, "home")}<span class="list-center${has ? "" : " is-time"}">${centro}</span>${time(m.awayTeam, "away")}</div>
      <div class="list-meta">${esc(meta)}</div>
    </div>
    <div class="list-side">${lado}</div>
  </article>`;
}

function renderList(){
  const box = $("#matchesList"); if(!box) return;
  const compOk = m => state.competition === "all" || m.competition?.code === state.competition;
  const now = Date.now();
  const results = state.matches.filter(m => m.status === "FINISHED" && compOk(m))
    .sort((a, b) => new Date(b.utcDate) - new Date(a.utcDate));
  const upcoming = state.matches.filter(m => isUpcoming(m, now) && compOk(m));
  $("#countResults").textContent = results.length;
  $("#countUpcoming").textContent = upcoming.length;
  document.querySelectorAll("[data-list-tab]").forEach(b => {
    const on = b.dataset.listTab === state.listTab;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });

  const list = state.listTab === "results" ? results : upcoming;
  if(!list.length){
    box.innerHTML = `<p class="empty-state">${state.listTab === "results"
      ? "Nenhum resultado com esse filtro. Mude o filtro de competição."
      : "Nenhum jogo marcado com esse filtro. Os próximos jogos aparecem aqui assim que forem divulgados."}</p>`;
    return;
  }

  const porMes = new Map();
  list.forEach(m => { const k = matchDate(m).slice(0, 7); if(!porMes.has(k)) porMes.set(k, []); porMes.get(k).push(m); });
  box.innerHTML = [...porMes.values()].map(itens => {
    const titulo = capitalizar(localDate(itens[0].utcDate, { month: "long", year: "numeric" }));
    let resumo = "";
    if(state.listTab === "results"){
      const n = { win: 0, draw: 0, loss: 0 };
      itens.forEach(m => { const r = resultOf(m); if(r) n[r]++; });
      resumo = `<span class="month-record" aria-label="${n.win} vitórias, ${n.draw} empates, ${n.loss} derrotas">` +
        `<b class="win${n.win ? "" : " zero"}">${n.win}V</b><b class="draw${n.draw ? "" : " zero"}">${n.draw}E</b><b class="loss${n.loss ? "" : " zero"}">${n.loss}D</b></span>`;
    }
    return `<div class="month-group"><h3>${esc(titulo)}</h3>${resumo}</div>${itens.map(listRow).join("")}`;
  }).join("");
}

// ---------- Aproveitamento: painel geral (casa/fora, últimos 5) e cards por competição ----------
function renderPerformance(){
  const box = $("#performanceBody"); if(!box) return;
  const novo = (name = "") => ({ name, j: 0, v: 0, e: 0, d: 0, gp: 0, gc: 0 });
  const soma = (g, r, gf, gc) => { g.j++; g.gp += gf; g.gc += gc; g[r === "win" ? "v" : r === "draw" ? "e" : "d"]++; };
  const geral = novo("Geral"), casa = novo(), fora = novo(), porComp = new Map();
  // Segue o filtro de competição (a situação não se aplica: só conta jogo finalizado)
  const filtroComp = state.competition !== "all";
  // Uma temporada por vez (ano do jogo). Abre na temporada atual; as anteriores ficam nos botões.
  const anoAtual = state.temporada || (state.matches.length ? anoDe(state.matches[state.matches.length - 1]) : new Date().getFullYear());
  const anos = [...new Set([anoAtual, ...state.matches.filter(resultOf).map(anoDe)])].sort((a, b) => b - a);
  const ano = anos.includes(state.perfAno) ? state.perfAno : anoAtual;
  seasonButtons($("#perfSeasons"), anos, ano, "data-perf-ano");
  const jogos = state.matches.filter(m => resultOf(m) && anoDe(m) === ano && (!filtroComp || m.competition?.code === state.competition)); // já em ordem de data
  const nomeComp = filtroComp ? (state.matches.find(m => m.competition?.code === state.competition)?.competition?.name || "") : "";
  jogos.forEach(m => {
    const r = resultOf(m), s = m.score.fullTime, emCasa = isGalo(m.homeTeam);
    const gf = emCasa ? s.home : s.away, gc = emCasa ? s.away : s.home;
    soma(geral, r, gf, gc);
    soma(emCasa ? casa : fora, r, gf, gc);
    const k = m.competition?.code || m.competition?.name || "outros";
    if(!porComp.has(k)) porComp.set(k, novo(m.competition?.name || "Outros"));
    soma(porComp.get(k), r, gf, gc);
  });
  if(!geral.j){
    const estreia = state.matches.find(m => anoDe(m) === ano && !resultOf(m) && (!filtroComp || m.competition?.code === state.competition) && isUpcoming(m, Date.now()));
    const adv = estreia ? (isGalo(estreia.homeTeam) ? estreia.awayTeam : estreia.homeTeam) : null;
    const quando = estreia ? ` A estreia é em ${localDate(estreia.utcDate, { day: "2-digit", month: "2-digit" })}, contra o ${teamName(adv)}.` : "";
    const outra = anos.length > 1 ? ` Toque em ${anos.find(a => a !== ano)} para ver a temporada anterior.` : "";
    box.innerHTML = `<p class="empty-state">${filtroComp
      ? `Ainda não há jogos finalizados nesta competição em ${ano}.${quando} Mude o filtro de competição ou a temporada.`
      : `O Galo ainda não jogou em ${ano}.${quando}${outra}`}</p>`;
    return;
  }

  const pts = g => g.v * 3 + g.e;
  const pct = g => g.j ? pts(g) / (g.j * 3) * 100 : 0;
  const fmt = g => `${pct(g).toFixed(1).replace(".", ",")}%`;
  const saldo = g => { const n = g.gp - g.gc; return n > 0 ? `+${n}` : String(n); };
  const local = (titulo, g) => `<div class="perf-place"><span class="perf-label">${titulo}</span>` +
    (g.j ? `<strong>${fmt(g)}</strong><small>${g.v}V ${g.e}E ${g.d}D em ${g.j} jogos</small>` : `<strong>—</strong><small>Sem jogos</small>`) + `</div>`;
  const ultimos = jogos.slice(-5).map(m => {
    const r = resultOf(m), s = m.score.fullTime;
    const jogo = `${teamName(m.homeTeam)} ${s.home} x ${s.away} ${teamName(m.awayTeam)}`;
    const dia = localDate(m.utcDate, { day: "2-digit", month: "2-digit" });
    return `<li class="perf-dot ${r}" title="${esc(`${jogo} · ${dia}`)}"><span aria-hidden="true">${{ win: "V", draw: "E", loss: "D" }[r]}</span><span class="sr-only">${esc(`${resultLabel[r]}: ${jogo}, ${dia}`)}</span></li>`;
  }).join("");

  const hero = `<article class="perf-hero">
    <div class="perf-hero-main">
      <span class="perf-label">${filtroComp ? `Aproveitamento: ${esc(nomeComp)}` : "Aproveitamento geral"} em ${ano}</span>
      <strong>${fmt(geral)}</strong>
      <small>${pts(geral)} de ${geral.j * 3} pontos em ${geral.j} jogos</small>
    </div>
    <div class="perf-hero-split">
      <div class="perf-stack" role="img" aria-label="${geral.v} vitórias, ${geral.e} empates e ${geral.d} derrotas">
        <i class="win" style="flex:${geral.v}"></i><i class="draw" style="flex:${geral.e}"></i><i class="loss" style="flex:${geral.d}"></i>
      </div>
      <ul class="perf-stack-legend">
        <li><b class="win">${geral.v}</b> vitórias</li><li><b class="draw">${geral.e}</b> empates</li><li><b class="loss">${geral.d}</b> derrotas</li>
      </ul>
      <dl class="perf-stats perf-hero-stats">
        <div><dt>GM</dt><dd>${geral.gp}</dd></div><div><dt>GC</dt><dd>${geral.gc}</dd></div><div><dt>SG</dt><dd>${saldo(geral)}</dd></div>
      </dl>
    </div>
    <div class="perf-hero-side">
      ${local("Em casa", casa)}${local("Fora", fora)}
      <div class="perf-recent"><span class="perf-label">Últimos 5 jogos</span><ol class="perf-dots" aria-label="Do mais antigo ao mais recente">${ultimos}</ol></div>
    </div>
  </article>`;

  const cards = [...porComp.values()].sort((a, b) => b.j - a.j || a.name.localeCompare(b.name)).map(g => {
    const p = pct(g), tier = p >= 60 ? "high" : p >= 40 ? "mid" : "low";
    return `<article class="perf-card">
      <header><h3>${esc(g.name)}</h3><strong class="perf-pct">${fmt(g)}</strong></header>
      <div class="perf-bar" role="img" aria-label="Aproveitamento de ${p.toFixed(1)}%"><i class="tier-${tier}" style="width:${p}%"></i></div>
      <dl class="perf-stats">
        <div><dt>J</dt><dd>${g.j}</dd></div><div><dt>V</dt><dd>${g.v}</dd></div><div><dt>E</dt><dd>${g.e}</dd></div><div><dt>D</dt><dd>${g.d}</dd></div>
        <div><dt>GM</dt><dd>${g.gp}</dd></div><div><dt>GC</dt><dd>${g.gc}</dd></div><div><dt>SG</dt><dd>${saldo(g)}</dd></div><div><dt>PTS</dt><dd>${pts(g)}</dd></div>
      </dl>
      <small>${pts(g)} de ${g.j * 3} pontos possíveis</small>
    </article>`;
  }).join("");

  box.innerHTML = filtroComp ? hero : `${hero}<h3 class="perf-section-title">Por competição</h3><div class="perf-grid">${cards}</div>`;
}

// ---------- Elenco ----------
const POSICOES = [
  { sigla: "G", nome: "Goleiros" }, { sigla: "D", nome: "Defensores" },
  { sigla: "M", nome: "Meio-campistas" }, { sigla: "F", nome: "Atacantes" },
];
// A ESPN manda o país em inglês; o que não estiver aqui aparece como veio
const PAISES = {
  Brazil: "Brasil", Ecuador: "Equador", Colombia: "Colômbia", Paraguay: "Paraguai", Uruguay: "Uruguai",
  Bolivia: "Bolívia", Guinea: "Guiné", Spain: "Espanha", Italy: "Itália", France: "França",
  Germany: "Alemanha", England: "Inglaterra", Mexico: "México", "United States": "Estados Unidos",
  Cameroon: "Camarões", Nigeria: "Nigéria", Ghana: "Gana", "Ivory Coast": "Costa do Marfim",
};
const DESTAQUES = [
  { titulo: "Artilheiro", campo: "gols", um: "gol", varios: "gols" },
  { titulo: "Garçom", campo: "assistencias", um: "assistência", varios: "assistências" },
  { titulo: "Mais jogos", campo: "jogos", um: "jogo", varios: "jogos" },
];

// Só é buscado quando a aba é aberta pela primeira vez; se falhar, dá para tentar de novo
async function loadSquad(){
  if(state.elenco || state.elencoCarregando) return;
  state.elencoCarregando = true;
  $("#squadBody").innerHTML = `<p class="empty-state">Carregando elenco…</p>`;
  try {
    const res = await fetch("/api/elenco");
    const data = await res.json().catch(() => ({}));
    if(!res.ok || !data.jogadores?.length) throw new Error(data.error || `HTTP ${res.status}`);
    state.elenco = data;
    renderSquad();
  } catch(e) {
    console.warn("Galo Day: elenco não carregou.", e);
    $("#squadBody").innerHTML = `<p class="empty-state">Não foi possível carregar o elenco agora. <button class="sim-clear" type="button" data-squad-retry>Tentar de novo</button></p>`;
  } finally {
    state.elencoCarregando = false;
  }
}

// Camisa listrada com o número; a de goleiro é cinza lisa
function camisaSvg(j){
  const corpo = "M34 6 6 20l9 25 11-4v53h48V41l11 4 9-25L66 6c-4 9-28 9-32 0z", id = `camisa-${esc(j.id)}`;
  const listras = j.posicao === "G" ? "" : [5, 25, 45, 65, 85].map(x => `<rect x="${x}" width="10" height="100" fill="#0c0c0c"/>`).join("");
  return `<svg class="squad-shirt" viewBox="0 0 100 100" aria-hidden="true"><clipPath id="${id}"><path d="${corpo}"/></clipPath>
    <g clip-path="url(#${id})"><rect width="100" height="100" fill="${j.posicao === "G" ? "#5b5f63" : "#f4f4f4"}"/>${listras}</g>
    <path class="squad-shirt-line" d="${corpo}"/><text x="50" y="70">${esc(j.numero ?? "")}</text></svg>`;
}

// Líder e os três seguintes; sem ninguém pontuando (começo do ano), o cartão não aparece
function squadLeader({ titulo, campo, um, varios }, jogadores){
  const lista = jogadores.filter(j => j.stats[campo] > 0)
    .sort((a, b) => b.stats[campo] - a.stats[campo] || a.stats.jogos - b.stats.jogos || a.nome.localeCompare(b.nome)).slice(0, 4);
  if(!lista.length) return "";
  const [lider, ...resto] = lista, n = lider.stats[campo];
  return `<article class="squad-leader">
    <h3>${titulo}</h3>
    <div class="squad-leader-top">${camisaSvg(lider)}<div>
      <p><strong>${n}</strong> ${n === 1 ? um : varios}</p><b>${esc(lider.nome)}</b>
    </div></div>
    <ol start="2">${resto.map(j => `<li><span>${esc(j.nome)}</span><b>${j.stats[campo]}</b></li>`).join("")}</ol>
  </article>`;
}

function squadRow(j){
  const pais = j.pais ? (PAISES[j.pais] || j.pais) : "";
  const retorno = j.lesao?.retorno && !isNaN(new Date(j.lesao.retorno)) ? `, volta prevista em ${localDate(j.lesao.retorno, { day: "2-digit", month: "2-digit" })}` : "";
  return `<li>
    <b>${esc(j.numero ?? "–")}</b>
    <span>${esc(j.nome)}${j.lesao ? ` <em class="result-badge loss">Lesionado${esc(retorno)}</em>` : ""}</span>
    ${j.idade != null ? `<small>${esc(j.idade)} anos</small>` : ""}
    ${j.bandeira ? `<img src="${esc(j.bandeira)}" alt="${esc(pais)}" title="${esc(pais)}" width="18" height="18" loading="lazy">` : `<i aria-hidden="true"></i>`}
  </li>`;
}

function renderSquad(){
  const { jogadores, temporada, parcial } = state.elenco;
  $("#squadYear").textContent = temporada;
  $("#squadNote").textContent = parcial
    ? "Alguma competição não respondeu: os números podem estar incompletos."
    : `Números somados de todas as competições de ${temporada}.`;
  const numero = (j) => Number(j.numero ?? 999);
  const ordem = [...jogadores].sort((a, b) => numero(a) - numero(b) || a.nome.localeCompare(b.nome));
  const grupos = (lista) => `<div class="squad-groups">${[...POSICOES, { sigla: null, nome: "Outros" }].map(p => {
    const doGrupo = lista.filter(j => p.sigla ? j.posicao === p.sigla : !POSICOES.some(x => x.sigla === j.posicao));
    return doGrupo.length ? `<section><h3>${p.nome}</h3><ul>${doGrupo.map(squadRow).join("")}</ul></section>` : "";
  }).join("")}</div>`;

  // Quem ainda não jogou no ano (quase todos da base) fica recolhido no fim, a não ser que esteja
  // lesionado ou que a temporada não tenha começado para ninguém
  const comecou = ordem.some(j => j.stats.jogos);
  const principal = ordem.filter(j => !comecou || j.stats.jogos || j.lesao);
  const semJogos = ordem.filter(j => !principal.includes(j));
  const lesionados = ordem.filter(j => j.lesao);
  const destaques = DESTAQUES.map(d => squadLeader(d, ordem)).join("");

  $("#squadBody").innerHTML =
    (destaques ? `<div class="squad-leaders">${destaques}</div>` : "") +
    (lesionados.length ? `<p class="squad-injured"><b>Lesionados (${lesionados.length}):</b> ${lesionados.map(j => esc(j.nome)).join(", ")}</p>` : "") +
    grupos(principal) +
    (semJogos.length ? `<details class="squad-more"><summary>Ainda sem jogos em ${temporada} (${semJogos.length})</summary>${grupos(semJogos)}</details>` : "");
}

// ---------- Classificação e simulador da rodada ----------
// Zonas do Brasileirão por posição. As vagas podem mudar conforme os campeões
// da Copa do Brasil e da Libertadores; revise a cada temporada.
const ZONAS = [
  { cls: "zona-lib", nome: "Libertadores", de: 1, ate: 4 },
  { cls: "zona-pre", nome: "Pré-Libertadores", de: 5, ate: 6 },
  { cls: "zona-sul", nome: "Sul-Americana", de: 7, ate: 12 },
  { cls: "zona-z4", nome: "Rebaixamento", de: 17, ate: 20 },
];
const zonaDe = (pos, total) => total === 20 ? ZONAS.find(z => pos >= z.de && pos <= z.ate) : null;

// Placares digitados no simulador: id do jogo -> [gols do mandante, gols do visitante]
state.sim = new Map();
const jogoAberto = (m) => ["SCHEDULED", "TIMED"].includes(m.status);

// Tabela com os placares simulados somados. Desempate: pontos, vitórias, saldo, gols marcados.
// Tabela mostrada: a da temporada atual (com o simulador) ou a final do ano anterior
function tabelaEscolhida(){
  const anterior = state.anterior && state.standingsAno === state.anterior.temporada;
  return anterior ? { ano: state.anterior.temporada, lista: state.anterior.standings, atual: false }
    : { ano: state.temporada, lista: state.standings || [], atual: true };
}

function simulatedTable(){
  const { lista, atual } = tabelaEscolhida();
  if(!atual) return { list: lista.map((c, i) => ({ ...c, pos: Number(c.rank) || i + 1, delta: 0 })), ativos: 0 };
  const base = lista.map((c, i) => ({ ...c, baseRank: Number(c.rank) || i + 1 }));
  const porId = new Map(base.map(c => [String(c.id), c]));
  const soma = (c, gm, gc) => {
    c.played++; c.goalsFor += gm; c.goalsAgainst += gc; c.goalDifference = c.goalsFor - c.goalsAgainst;
    if(gm > gc){ c.wins++; c.points += 3; } else if(gm === gc){ c.draws++; c.points++; } else c.losses++;
  };
  let ativos = 0;
  (state.rodada || []).forEach(m => {
    const g = state.sim.get(m.id);
    if(!jogoAberto(m) || !g || g[0] == null || g[1] == null) return;
    const casa = porId.get(String(m.home.id)), fora = porId.get(String(m.away.id));
    if(!casa || !fora) return;
    ativos++;
    soma(casa, g[0], g[1]); soma(fora, g[1], g[0]);
  });
  if(ativos) base.sort((a, b) => b.points - a.points || b.wins - a.wins || b.goalDifference - a.goalDifference || b.goalsFor - a.goalsFor || a.baseRank - b.baseRank);
  else base.sort((a, b) => a.baseRank - b.baseRank);
  base.forEach((c, i) => { c.pos = i + 1; c.delta = ativos ? c.baseRank - c.pos : 0; });
  return { list: base, ativos };
}

function renderStandings(){
  const body = $("#standingsBody");
  if(!body) return;

  const { list, ativos } = simulatedTable();
  const escolhida = tabelaEscolhida();
  $("#simTag").classList.toggle("hidden", !ativos);
  $("#standingsYear").textContent = escolhida.ano || "";
  $("#standingsLayout").classList.toggle("sem-sim", !escolhida.atual);
  seasonButtons($("#standingsSeasons"), state.anterior ? [state.temporada, state.anterior.temporada] : [], escolhida.ano, "data-tabela-ano");
  // Temporada nova sem jogos: todos zerados, em ordem alfabética
  const zerada = escolhida.atual && list.length > 0 && list.every(c => !c.played) && !ativos;
  const estreia = zerada ? primeiroJogoBra() : null;
  const nota = $("#standingsNote");
  nota.classList.toggle("hidden", !zerada && escolhida.atual);
  nota.textContent = !escolhida.atual ? `Classificação final de ${escolhida.ano}.`
    : zerada ? `A tabela começa a contar na 1ª rodada${estreia ? `, em ${localDate(estreia.utcDate, { day: "2-digit", month: "2-digit" })}` : ""}. Até lá, os times aparecem em ordem alfabética.` : "";
  if(!list.length){
    body.innerHTML = `<tr><td colspan="11" class="empty-state standings-empty">A classificação aparece aqui quando a ESPN publicar a tabela.</td></tr>`;
    $("#zoneLegend").innerHTML = "";
    return;
  }

  body.innerHTML = list.map((c, i) => {
    const galo = isGalo({ name: c.name });
    const zona = zerada ? null : zonaDe(c.pos, list.length);
    // Linha mais forte onde uma zona acaba e outra começa
    const proxima = zerada ? null : list[i + 1] ? zonaDe(c.pos + 1, list.length) : zona;
    const corte = proxima !== zona ? " zone-end" : "";
    const crest = crestImg(c.crest, 48);
    const pct = c.played ? Math.round(c.points / (c.played * 3) * 100) : 0;
    const sg = c.goalDifference > 0 ? `+${c.goalDifference}` : c.goalDifference;
    const mov = c.delta
      ? `<span class="rank-move ${c.delta > 0 ? "up" : "down"}" title="${c.delta > 0 ? "Subiu" : "Caiu"} ${Math.abs(c.delta)} na simulação">${c.delta > 0 ? "▲" : "▼"}${Math.abs(c.delta)}</span>`
      : "";
    return `<tr class="${zona ? zona.cls : ""}${galo ? " galo" : ""}${corte}">
      <td class="standings-rank"><span>${c.pos}</span>${mov}</td>
      <td><div class="standings-club">${crest}<span>${esc(c.shortName || c.name)}</span></div></td>
      <td class="points-cell">${c.points}</td>
      <td>${c.played}</td><td>${c.wins}</td><td>${c.draws}</td><td>${c.losses}</td>
      <td class="col-extra">${c.goalsFor}</td><td class="col-extra">${c.goalsAgainst}</td>
      <td>${sg}</td><td class="col-extra">${pct}%</td>
    </tr>`;
  }).join("");

  $("#zoneLegend").innerHTML = list.length === 20 && !zerada
    ? ZONAS.map(z => `<li class="${z.cls}"><i></i>${z.nome} (${z.de}º a ${z.ate}º)</li>`).join("") +
      `<li class="zone-note">As vagas podem mudar conforme os campeões da Copa do Brasil e da Libertadores.</li>`
    : "";

  // Resumo do Galo no simulador
  const g = list.find(c => isGalo({ name: c.name }));
  const box = $("#simGalo");
  box.classList.toggle("hidden", !ativos || !g);
  if(ativos && g){
    box.textContent = g.delta
      ? `Galo na simulação: ${g.baseRank}º → ${g.pos}º`
      : `Galo na simulação: continua em ${g.pos}º`;
  }
}

function renderSimulator(){
  const box = $("#simBody"); if(!box) return;
  const abertos = (state.rodada || []).filter(jogoAberto);
  $("#simClear").classList.toggle("hidden", !state.sim.size);
  if(!abertos.length){
    box.innerHTML = `<p class="empty-state">Não há jogos do Brasileirão marcados para simular agora. O simulador volta quando a próxima rodada for divulgada.</p>`;
    return;
  }
  const lado = (t) => `${crestImg(t.crest, 48)}<span>${esc(t.shortName || t.name || "A definir")}</span>`;
  box.innerHTML = abertos.map(m => {
    const g = state.sim.get(m.id) || [];
    const quando = `${localDate(m.utcDate, { weekday: "short", day: "2-digit", month: "2-digit" }).replace(/\./g, "")} · ${localTime(m.utcDate)}`;
    const galo = isGalo(m.home) || isGalo(m.away);
    const campo = (i, t) => `<input class="sim-input" type="number" min="0" max="20" inputmode="numeric" data-sim="${esc(m.id)}" data-side="${i}" value="${g[i] ?? ""}" aria-label="Gols do ${esc(t.shortName || t.name || "time")}">`;
    return `<div class="sim-match${galo ? " is-galo" : ""}">
      <span class="sim-date">${esc(quando)}</span>
      <div class="sim-team home">${lado(m.home)}</div>
      ${campo(0, m.home)}<span class="sim-x">x</span>${campo(1, m.away)}
      <div class="sim-team away">${lado(m.away)}</div>
    </div>`;
  }).join("");
}

// Digitar um placar recalcula só a tabela, para o campo não perder o foco
document.addEventListener("input", e => {
  const el = e.target.closest?.("[data-sim]"); if(!el) return;
  const id = el.dataset.sim, side = Number(el.dataset.side);
  const n = el.value === "" ? null : Math.max(0, Math.min(20, Math.floor(Number(el.value))));
  const g = state.sim.get(id) || [null, null];
  g[side] = Number.isFinite(n) ? n : null;
  if(g[0] == null && g[1] == null) state.sim.delete(id); else state.sim.set(id, g);
  $("#simClear").classList.toggle("hidden", !state.sim.size);
  renderStandings();
});

// ---------- Detalhes do jogo (janela ao clicar) ----------
const detailCache = new Map();
let currentModalId = null;

function buildModal(){
  const el = document.createElement("div");
  el.id = "matchModal"; el.className = "modal hidden";
  el.innerHTML = `<div class="modal-backdrop" data-close></div>
    <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <button class="modal-close" data-close aria-label="Fechar">×</button>
      <div id="modalBody"></div>
    </div>`;
  document.body.appendChild(el);
  el.addEventListener("click", e => { if(e.target.closest("[data-close]")) closeModal(); });
  document.addEventListener("keydown", e => { if(e.key === "Escape") closeModal(); });
}

function closeModal(){
  const aberto = currentModalId;
  currentModalId = null;
  $("#matchModal")?.classList.add("hidden");
  if(aberto && location.hash.startsWith("#jogo/")){
    // Aberto por clique: volta no histórico. Aberto por link: troca o endereço pelo da aba atual.
    if(history.state?.jogo) history.back();
    else history.replaceState(null, "", HASH_DA_ABA[state.view]);
  }
}

// Linha tática a partir da posição ESPN (0=GK … 5=ataque)
function tacticalLine(pos){
  const p = String(pos || "").toUpperCase();
  if(/^G|GK|GOL/.test(p)) return 0;
  if(/RB|LB|CB|CD|WB|RWB|LWB|DEF|BACK|^D$/.test(p)) return 1;
  if(/DM|CDM|VOL|MDC/.test(p)) return 2;
  if(/AM|CAM|OM|SA|MEI.*ATA|ATA.*MEI/.test(p)) return 4;
  if(/F|ST|CF|SS|FW|ATA|W$|LW|RW|PON/.test(p)) return 5;
  // CM, LM, RM, M e afins
  return 3;
}

// Ordena lateralmente: esquerda → direita
function sideRank(pos){
  const p = String(pos || "").toUpperCase();
  if(/LB|LWB|LM|LW|CD-L|LCB|CM-L|AM-L|^L$/.test(p)) return 0;
  if(/CD-R|RCB|CM-R|AM-R|RB|RWB|RM|RW|^R$/.test(p)) return 4;
  return 2;
}

function shortPlayerName(name){
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if(parts.length <= 1) return parts[0] || "—";
  const last = parts[parts.length - 1];
  if(last.length >= 3) return last;
  return parts.slice(-2).join(" ");
}

function teamLines(side){
  const starters = side?.starters || [];
  const buckets = [[], [], [], [], [], []];
  starters.forEach(p => {
    buckets[Math.min(5, Math.max(0, tacticalLine(p.position)))].push(p);
  });
  // Fallback se não houver posições
  const onlyGkOrEmpty = buckets.slice(1).every(b => !b.length);
  if(onlyGkOrEmpty && starters.length){
    buckets.forEach((_, i) => { buckets[i] = []; });
    starters.forEach(p => {
      const fp = Number(p.formationPlace) || 99;
      if(fp <= 1) buckets[0].push(p);
      else if(fp <= 5) buckets[1].push(p);
      else if(fp <= 7) buckets[2].push(p);
      else if(fp <= 10) buckets[3].push(p);
      else buckets[5].push(p);
    });
  }
  return buckets
    .map(list => [...list].sort((a, b) =>
      sideRank(a.position) - sideRank(b.position) ||
      (a.formationPlace ?? 99) - (b.formationPlace ?? 99)
    ))
    .filter(list => list.length);
}

function halfPitchHtml(side, { away = false } = {}){
  const lines = teamLines(side); // GK → ataque
  const galo = /atletico[\s-]*(mg|mineiro)/i.test(normalizeName(side?.teamName));
  const playerCls = galo ? "pitch-player is-galo" : "pitch-player";

  const cols = lines.map(list => {
    const players = list.map(p => {
      // Marcadores no número: bolinha = gol, seta = saiu substituído
      const gols = (p.goals || []).filter(g => !g.ownGoal);
      const dica = [p.name, ...gols.map(g => `gol aos ${g.minute}`), p.subbedOut ? `saiu aos ${p.subMinute || "?"}` : ""].filter(Boolean).join(" · ");
      const bola = gols.length ? `<b class="pitch-goal" aria-hidden="true">${gols.length > 1 ? gols.length : ""}</b>` : "";
      const saiu = p.subbedOut ? `<b class="pitch-out" aria-hidden="true">↓</b>` : "";
      return `<div class="${playerCls}" title="${esc(dica)}">
        <span class="pitch-num">${esc(p.jersey || "·")}${bola}${saiu}</span>
        <span class="pitch-name" aria-hidden="true">${esc(shortPlayerName(p.name))}</span>
        <span class="sr-only">${esc(dica)}</span>
      </div>`;
    }).join("");
    return `<div class="pitch-col">${players}</div>`;
  }).join("");

  return `<div class="pitch-half${away ? " is-away" : ""}">${cols || `<p class="lineup-empty">—</p>`}</div>`;
}

function benchListHtml(side){
  const bench = side?.bench || [];
  if(!bench.length) return "";
  // Quem entrou vem primeiro, com o minuto; a ESPN marca todo reserva como "SUB", que não diz nada
  const minutoNum = p => parseInt(p.subMinute, 10) || 999;
  const ordem = [...bench].sort((a, b) =>
    Number(Boolean(b.subbedIn)) - Number(Boolean(a.subbedIn)) || (a.subbedIn ? minutoNum(a) - minutoNum(b) : 0));
  const items = ordem.map(p => {
    const gols = (p.goals || []).filter(g => !g.ownGoal).map(g => `gol aos ${g.minute}`);
    const info = p.subbedIn
      ? [`Entrou aos ${p.subMinute || "?"}`, ...gols].join(" · ")
      : (p.position && p.position !== "SUB" ? p.position : "");
    return `<li class="${p.subbedIn ? "is-in" : ""}"><span class="lineup-jersey">${esc(p.jersey || "—")}</span><span>${esc(p.name)}</span><span class="lineup-pos">${esc(info)}</span></li>`;
  }).join("");
  return `<div>
    <div class="lineup-bench-title">Reservas · ${esc(side.teamName || "")}</div>
    <ul class="lineup-list">${items}</ul>
  </div>`;
}

// Escalações na ordem mandante, visitante
function ladosEscalacao(m, list){
  const homeName = normalizeName(m.homeTeam?.name || m.homeTeam?.shortName);
  const ordered = [...(list || [])].sort((a, b) =>
    (normalizeName(a.teamName) === homeName ? 0 : 1) - (normalizeName(b.teamName) === homeName ? 0 : 1));
  return { home: ordered[0] || null, away: ordered[1] || null };
}

// Autores dos gols embaixo do placar, cada um do lado do seu time
function golsHtml(m, det){
  const goals = det?.goals || [];
  if(!goals.length) return "";
  const { home, away } = ladosEscalacao(m, det.lineups);
  if(!home || !away) return "";
  const item = g => `<li>${esc(g.player)} ${esc(g.minute || "")}${g.penalty ? " (pên.)" : ""}${g.ownGoal ? " (contra)" : ""}</li>`;
  const lado = id => goals.filter(g => String(g.teamId) === String(id)).map(item).join("");
  return `<div class="modal-goals"><ul class="home">${lado(home.teamId)}</ul><ul class="away">${lado(away.teamId)}</ul></div>`;
}

function lineupSection(m, det, loading){
  if(loading) return `<p class="modal-muted">Carregando escalações…</p>`;
  const list = det?.lineups || [];
  if(!list.length){
    if(det?.erro){
      return `<p class="modal-muted">Não foi possível carregar a escalação (${esc(det.erro)}).</p>`;
    }
    return `<p class="modal-muted">Escalação ainda não disponível (geralmente sai perto do horário do jogo ou após o apito inicial).</p>`;
  }

  const { home, away } = ladosEscalacao(m, list);

  const head = `
    <div class="lineup-head">
      <div class="lineup-head-team">
        <span>${esc(home?.teamName || m.homeTeam?.name || "Mandante")}</span>
        ${home?.formation ? `<span class="lineup-formation">${esc(home.formation)}</span>` : ""}
      </div>
      <div class="lineup-head-team" style="margin-left:auto;text-align:right">
        ${away?.formation ? `<span class="lineup-formation">${esc(away.formation)}</span>` : ""}
        <span>${esc(away?.teamName || m.awayTeam?.name || "Visitante")}</span>
      </div>
    </div>`;

  const pitch = `
    <div class="pitch-full">
      <div class="pitch-full-marks">
        <div class="pitch-box-l"></div>
        <div class="pitch-box-r"></div>
      </div>
      <div class="pitch-halves">
        ${halfPitchHtml(home, { away: false })}
        ${halfPitchHtml(away, { away: true })}
      </div>
    </div>`;

  const benches = [benchListHtml(home), benchListHtml(away)].filter(Boolean).join("");

  const temMarcas = [home, away].some(t => (t?.starters || []).some(p => p.subbedOut || (p.goals || []).length));
  const legenda = temMarcas
    ? `<p class="pitch-legend" aria-hidden="true"><span><b class="pitch-goal"></b> Gol</span><span><b class="pitch-out">↓</b> Saiu substituído</span></p>`
    : "";

  return `<div class="lineup-wrap">
    ${head}
    ${pitch}
    ${legenda}
    ${benches ? `<div class="bench-grid">${benches}</div>` : ""}
  </div>`;
}

function modalHTML(m, det, loading){
  const h = m.homeTeam, a = m.awayTeam, s = m.score?.fullTime;
  const has = s?.home != null && s?.away != null, r = resultOf(m);
  const crest = (t) => crestImg(t?.crest, 128, "modal-crest");
  const local = [det?.venue?.name || m.venue, det?.venue?.city].filter(Boolean).join(" · ");
  const canais = (det?.broadcasts?.length ? det.broadcasts : m.broadcasts) || [];
  const dataTxt = localDate(m.utcDate, {weekday:"long", day:"2-digit", month:"long", year:"numeric"});
  const aviso = det?.erro ? `<p class="modal-muted">Não foi possível carregar todos os detalhes (${esc(det.erro)}).</p>` : "";
  // A ESPN às vezes informa canais de fora do Brasil; o cadastro manual (Supabase) é confiável
  const notaCanal = m.source === "espn" && canais.length ? `<small>Informado pela ESPN, pode ser de outro país.</small>` : "";
  return `
    <div class="modal-head">
      <div class="modal-comp" id="modalTitle">${esc(m.competition?.name || "Competição")}</div>
      <div class="modal-teams">
        <div class="modal-team">${crest(h)}<span>${esc(h?.name || h?.shortName || "—")}</span></div>
        <div class="modal-score">${has ? `${s.home}<i>x</i>${s.away}` : `<i>x</i>`}</div>
        <div class="modal-team">${crest(a)}<span>${esc(a?.name || a?.shortName || "—")}</span></div>
      </div>
      ${golsHtml(m, det)}
      ${r ? `<span class="result-badge ${r}">${resultLabel[r]}</span>` : ""}
    </div>
    <dl class="modal-info">
      <div><dt>Data</dt><dd>${esc(dataTxt)}</dd></div>
      <div><dt>Horário</dt><dd>${esc(localTime(m.utcDate))} (Brasília)</dd></div>
      <div><dt>Situação</dt><dd>${esc(statusNames[m.status] || m.status || "—")}</dd></div>
      <div><dt>Local</dt><dd>${esc(local || "A confirmar")}</dd></div>
      ${canais.length ? `<div class="modal-info-wide"><dt>Onde assistir</dt><dd>${esc(canais.join(", "))}${notaCanal}</dd></div>` : ""}
    </dl>
    ${aviso}
    <h4 class="modal-title">Escalação</h4>
    ${lineupSection(m, det, loading)}`;
}

// Jogos da ESPN já trazem eventId e liga (ver api/football.js)
async function fetchMatchDetails(m){
  const res = await fetch(`/api/jogo?event=${encodeURIComponent(m.eventId)}&liga=${encodeURIComponent(m.liga)}`);
  const det = await res.json().catch(() => null);
  if(!res.ok || !det) throw new Error(det?.error || `HTTP ${res.status}`);
  return det;
}

async function openMatch(id, { fromUrl = false } = {}){
  const m = state.matches.find(x => x.id === id);
  if(!m) return;
  // Cada jogo aberto ganha um endereço (#jogo/ID): dá para compartilhar, e o Voltar fecha a janela
  if(!fromUrl && location.hash !== `#jogo/${id}`){ history.pushState({ jogo: true }, "", `#jogo/${id}`); }
  currentModalId = id;
  $("#matchModal").classList.remove("hidden");
  const body = $("#modalBody");

  const canFetch = m.source === "espn" && m.eventId && m.liga;
  if(!canFetch){ body.innerHTML = modalHTML(m, null, false); return; }
  if(detailCache.has(id)){ body.innerHTML = modalHTML(m, detailCache.get(id), false); return; }

  body.innerHTML = modalHTML(m, null, true);
  try{
    const det = await fetchMatchDetails(m);
    detailCache.set(id, det);
    if(currentModalId === id) body.innerHTML = modalHTML(m, det, false);
  }catch(err){
    if(currentModalId === id) body.innerHTML = modalHTML(m, { erro: err.message, lineups: [] }, false);
  }
}

// Clique (ou Enter) em qualquer jogo abre os detalhes
document.addEventListener("click", e => {
  const card = e.target.closest("[data-match-id]");
  if(card) openMatch(card.dataset.matchId);
});
document.addEventListener("keydown", e => {
  if(e.key !== "Enter") return;
  const card = e.target.closest?.("[data-match-id]");
  if(card) openMatch(card.dataset.matchId);
});

// ---------- Trocar de aba ----------
// Cada aba tem um endereço (#classificacao etc.), para o Voltar do celular e para compartilhar
const HASH_DA_ABA = { calendar: "#calendario", list: "#jogos", standings: "#classificacao", performance: "#aproveitamento", squad: "#elenco" };
const ABA_DO_HASH = Object.fromEntries(Object.entries(HASH_DA_ABA).map(([v, h]) => [h, v]));

function setView(view, { fromUrl = false } = {}){
  if(!HASH_DA_ABA[view]) view = "calendar";
  const mudou = state.view !== view;
  state.view=view;
  $("#calendarView").classList.toggle("hidden",view!=="calendar");
  $("#listView").classList.toggle("hidden",view!=="list");
  $("#standingsView").classList.toggle("hidden",view!=="standings");
  $("#performanceView").classList.toggle("hidden",view!=="performance");
  $("#squadView").classList.toggle("hidden",view!=="squad");
  // O ingresso do próximo jogo e os cartões de resumo ficam só no Calendário (a tela inicial)
  $("#ticket").classList.toggle("only-home-hidden",view!=="calendar");
  document.querySelector(".summary-grid")?.classList.toggle("only-home-hidden",view!=="calendar");
  // Classificação e Elenco não usam filtros; no Aproveitamento só a competição faz sentido
  $("#toolbar").classList.toggle("only-home-hidden",view==="standings"||view==="squad");
  $("#statusFilter").closest("label")?.classList.toggle("only-home-hidden",view==="performance");
  document.querySelectorAll("[data-view]").forEach(b=>{
    const on=b.dataset.view===view;
    b.classList.toggle("active",on);
    if(on) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current");
  });
  if(view==="standings") renderStandings();
  if(view==="performance") renderPerformance();
  if(view==="squad") loadSquad();
  if(!fromUrl && location.hash !== HASH_DA_ABA[view]) history.pushState(null, "", HASH_DA_ABA[view]);
  if(mudou) window.scrollTo({top:0});
}

// Lê o endereço: #classificacao abre a aba; #jogo/ID abre o jogo (depois que os jogos carregam)
function applyHash(){
  const h = decodeURIComponent(location.hash);
  if(h.startsWith("#jogo/")){
    const id = h.slice(6);
    if(!state.loaded) return;
    if(currentModalId !== id) openMatch(id, { fromUrl: true });
    return;
  }
  if(currentModalId){ currentModalId = null; $("#matchModal")?.classList.add("hidden"); }
  setView(ABA_DO_HASH[h] || "calendar", { fromUrl: true });
}
window.addEventListener("popstate", applyHash);

// ---------- Inicialização ----------
buildModal();

document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>setView(b.dataset.view)));
$("#seasonBtn").addEventListener("click",()=>{
  // "Ver o aproveitamento do ano": abre no ano que acabou de terminar
  const last=[...state.matches].reverse().find(m=>resultOf(m));
  if(last) state.perfAno=anoDe(last);
  setView("performance");
});
$("#squadBody").addEventListener("click",e=>{if(e.target.closest("[data-squad-retry]"))loadSquad()});
$("#perfSeasons").addEventListener("click",e=>{const b=e.target.closest("[data-perf-ano]");if(!b)return;state.perfAno=Number(b.dataset.perfAno);renderPerformance()});
$("#standingsSeasons").addEventListener("click",e=>{const b=e.target.closest("[data-tabela-ano]");if(!b)return;state.standingsAno=Number(b.dataset.tabelaAno);renderStandings()});
// Filtros: no celular ficam recolhidos atrás de um botão
$("#filtersToggle").addEventListener("click",()=>{
  const aberto=$("#toolbar").classList.toggle("open");
  $("#filtersToggle").setAttribute("aria-expanded",String(aberto));
});
function updateFiltersToggle(){
  const n=(state.competition!=="all")+(state.status!=="all");
  $("#filtersToggle").textContent=n?`Filtros (${n})`:"Filtros";
}
document.querySelectorAll("[data-list-tab]").forEach(b=>b.addEventListener("click",()=>{state.listTab=b.dataset.listTab;renderList();}));
$("#simClear").addEventListener("click",()=>{state.sim.clear();renderSimulator();renderStandings();});

// Atualização automática: a cada minuto quando há jogo ao vivo ou começando em até 30 min
setInterval(()=>{
  if(document.visibilityState!=="visible" || !state.loaded) return;
  const now=Date.now();
  const perto=state.matches.some(m=>isLive(m) || (m.status!=="FINISHED" && Math.abs(new Date(m.utcDate).getTime()-now) < 30*60e3));
  if(perto) loadMatches({ silent: true });
}, 60e3);
$("#prevMonth").addEventListener("click",()=>{state.month.setMonth(state.month.getMonth()-1);renderCalendar()});
$("#nextMonth").addEventListener("click",()=>{state.month.setMonth(state.month.getMonth()+1);renderCalendar()});
$("#selectedDayMatches").addEventListener("click",e=>{const b=e.target.closest("[data-jump]");if(!b)return;state.selectedDate=b.dataset.jump;const d=new Date(b.dataset.jump+"T12:00:00");state.month=new Date(d.getFullYear(),d.getMonth(),1);renderCalendar();renderSelectedDay()});
$("#todayBtn").addEventListener("click",()=>{const now=new Date();state.month=new Date(now.getFullYear(),now.getMonth(),1);state.selectedDate=localDateKey(now.toISOString());renderCalendar();renderSelectedDay()});
$("#competitionFilter").addEventListener("change",e=>{state.competition=e.target.value;updateFiltersToggle();renderAll()});
$("#statusFilter").addEventListener("change",e=>{state.status=e.target.value;updateFiltersToggle();renderAll()});

// ---------- Avisos no celular (web push) ----------
// O aparelho se inscreve na função push-inscricao do Supabase; quem manda os avisos
// (início, gols, intervalo, 2º tempo e fim) é o vigia-galo, rodando lá a cada minuto.
const PUSH_URL = `${SUPABASE_URL}/functions/v1/push-inscricao`;
const pushBtn = $("#pushBtn"), pushNote = $("#pushNote");
const pushSuportado = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const naTelaInicial = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

function avisoPush(texto){ pushNote.textContent = texto; pushNote.classList.toggle("hidden", !texto); }
function estadoPush(ligado){
  pushBtn.setAttribute("aria-pressed", String(ligado));
  const rotulo = ligado ? "Avisos ligados · toque para desligar" : "Avisar os lances do Galo";
  pushBtn.setAttribute("aria-label", rotulo);
  pushBtn.title = rotulo;
}
// Chave pública em base64url -> bytes, como o PushManager pede
function chaveBytes(b64){
  const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - b64.length % 4) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}
async function pushFetch(method, body){
  const res = await fetch(PUSH_URL, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if(!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function iniciarPush(){
  if(location.protocol === "file:") return;
  // iPhone só recebe avisos com o site adicionado à tela inicial
  if(!pushSuportado){
    if(ehIOS && !naTelaInicial) pushBtn.classList.remove("hidden");
    return;
  }
  pushBtn.classList.remove("hidden");
  try{
    const reg = await navigator.serviceWorker.register("/sw.js");
    const sub = await reg.pushManager.getSubscription();
    estadoPush(!!sub && Notification.permission === "granted");
    // Reenvia a inscrição (se o servidor tiver apagado, ela volta)
    if(sub && Notification.permission === "granted") pushFetch("POST", sub.toJSON()).catch(() => {});
  }catch(e){ console.warn("Galo Day: service worker", e); }
}

pushBtn.addEventListener("click", async () => {
  if(!pushSuportado){
    avisoPush("No iPhone: toque em Compartilhar › Adicionar à Tela de Início e abra o Galo Day por lá para ligar os avisos.");
    return;
  }
  pushBtn.disabled = true; avisoPush("");
  try{
    const reg = await navigator.serviceWorker.ready;
    const atual = await reg.pushManager.getSubscription();
    if(pushBtn.getAttribute("aria-pressed") === "true" && atual){
      await pushFetch("DELETE", { endpoint: atual.endpoint }).catch(() => {});
      await atual.unsubscribe();
      estadoPush(false);
      avisoPush("Avisos desligados.");
      return;
    }
    const perm = await Notification.requestPermission();
    if(perm !== "granted"){
      avisoPush(perm === "denied" ? "As notificações estão bloqueadas. Libere nas configurações do navegador para receber os avisos." : "");
      return;
    }
    const { publicKey } = await pushFetch("GET");
    const sub = atual || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveBytes(publicKey) });
    await pushFetch("POST", sub.toJSON());
    estadoPush(true);
    avisoPush("Pronto! Você vai receber o início, os gols, o intervalo e o fim dos jogos do Galo.");
  }catch(e){
    console.warn("Galo Day: avisos", e);
    avisoPush("Não foi possível ligar os avisos agora. Tente de novo em instantes.");
  }finally{
    pushBtn.disabled = false;
  }
});
iniciarPush();

applyHash();
loadMatches().then(()=>{ if(location.hash.startsWith("#jogo/")) applyHash(); });

// ---------- Animação de entrada (sem som) ----------
// Novo visual: um ingresso preto (como o do próximo jogo) aparece sobre as faixas do gramado,
// o código de barras é impresso e o canhoto é destacado na catraca, liberando a entrada.
(function intro(){
  // Toca em toda abertura do site (um toque pula)
  // Quem abre um link direto (um jogo, a classificação) vai direto ao conteúdo
  if(location.hash && location.hash !== "#") return;
  // Quem desativou animações no sistema vai direto para o calendário
  if(window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const el = document.createElement("div");
  el.id = "intro";
  el.setAttribute("aria-hidden", "true");

  el.innerHTML = `
    <div class="ing">
      <div class="ing-main">
        <span class="brand-mark">G</span>
        <div>
          <strong class="ing-nome">${"GALO DAY".split("").map((l, i) =>
    l === " " ? `<span class="intro-espaco"> </span>` : `<span class="intro-letra" style="animation-delay:${0.55 + i * 0.05}s">${l}</span>`).join("")}<span class="brand-dot ing-ponto">.</span></strong>
          <small>CALENDÁRIO DE JOGOS</small>
        </div>
      </div>
      <div class="ing-stub">
        <small>ENTRADA</small>
        <div class="ing-barras"></div>
      </div>
    </div>`;

  document.body.appendChild(el);
  document.body.style.overflow = "hidden";
  let fechado = false;
  function fechar(){
    if(fechado) return;
    fechado = true;
    el.classList.add("sair");
    setTimeout(() => { el.remove(); document.body.style.overflow = ""; }, 900);
  }
  setTimeout(fechar, 2300);             // fecha sozinha
  el.addEventListener("click", fechar); // ou ao clicar
  document.addEventListener("keydown", e => { if(e.key === "Escape") fechar(); });
})();

// ---------- Tema: Claro ou Escuro (sem escolha salva, escuro) ----------
(function temaDoSite(){
  const lerEscolha = () => { try { return localStorage.getItem("tema") || "escuro"; } catch { return "escuro"; } };
  function aplicar(){
    const escolha = lerEscolha();
    const claro = escolha === "claro";
    document.documentElement.dataset.theme = claro ? "light" : "dark";
    const meta = document.getElementById("themeColor"); if (meta) meta.content = claro ? "#ffffff" : "#101010";
    document.querySelectorAll(".theme-switch [data-tema]").forEach(b => b.setAttribute("aria-checked", String(b.dataset.tema === (claro ? "claro" : "escuro"))));
  }
  const html = document.documentElement;
  const semMovimento = matchMedia("(prefers-reduced-motion: reduce)");
  document.querySelectorAll(".theme-switch [data-tema]").forEach(b => b.addEventListener("click", () => {
    try { localStorage.setItem("tema", b.dataset.tema); } catch {}
    // Ícone escolhido dá um giro
    b.classList.remove("girar"); void b.offsetWidth; b.classList.add("girar");
    const alvo = b.dataset.tema === "claro" ? "light" : "dark";
    if (semMovimento.matches || alvo === html.dataset.theme) { aplicar(); return; }
    if (document.startViewTransition) {
      // O novo tema se abre num círculo a partir do botão clicado
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      html.style.setProperty("--tema-x", `${x}px`);
      html.style.setProperty("--tema-y", `${y}px`);
      html.style.setProperty("--tema-r", `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
      html.classList.add("tema-revela");
      document.startViewTransition(aplicar).finished.finally(() => html.classList.remove("tema-revela"));
    } else {
      // Navegadores sem View Transitions: as cores mudam suavemente
      html.classList.add("tema-trocando"); aplicar();
      setTimeout(() => html.classList.remove("tema-trocando"), 450);
    }
  }));
  aplicar();
})();
