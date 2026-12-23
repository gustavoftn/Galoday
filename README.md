# Galo Day

Calendário de jogos do Atlético-MG: próximos jogos, resultados, classificação do Brasileirão com simulador da rodada e aproveitamento por competição, sempre no horário de Brasília.

Site: https://galoday.vercel.app

## Como funciona

É um site estático (HTML, CSS e JavaScript puros, sem etapa de build) publicado na Vercel, com duas funções serverless em `api/`.

| Arquivo | O que faz |
|---|---|
| `index.html` | Estrutura da página e tags de compartilhamento |
| `css/style.css` | Todo o visual, com as cores em variáveis CSS (o site é só no tema escuro) |
| `js/script.js` | Busca os dados, desenha o calendário, a lista, a classificação (com o simulador da rodada), o aproveitamento e a janela de detalhes; gera o arquivo de agenda (.ics) |
| `api/football.js` | Busca na ESPN os jogos do Galo (Brasileirão, Copa do Brasil, Libertadores, Sul-Americana e Campeonato Mineiro) e da base (Copinha, Brasileirão Sub-20 e Copas do Brasil Sub-20 e Sub-17), a classificação e a rodada atual do Brasileirão |
| `api/jogo.js` | Busca na ESPN os detalhes de um jogo (escalações, transmissão, estádio) |
| `api/agenda.js` | Agenda dos jogos para sincronizar com o calendário do celular ou do computador (`webcal://galoday.vercel.app/api/agenda`), que se atualiza sozinha |
| `manifest.webmanifest`, `img/icon-*.png`, `img/apple-touch-icon.png` | Permitem instalar o site como app na tela inicial |
| `og-image.png` | Imagem que aparece ao compartilhar o link |

## De onde vêm os dados

- **ESPN** (pela função `api/football.js`): calendário, placares, classificação e a rodada atual do Brasileirão (todos os jogos, para o simulador). A resposta fica em cache por 5 minutos, ou 30 segundos quando há jogo em andamento.
- **Supabase**, tabela `jogos_manuais`: jogos cadastrados à mão, para quando a ESPN não tem a partida ou a transmissão. Campos usados: `data`, `horario`, `mandante`, `visitante`, `competicao`, `status`, `gols_mandante`, `gols_visitante`, `estadio`, `transmissao` (canais separados por vírgula).

A ESPN não publica o futebol feminino do Galo: esses jogos entram por `jogos_manuais`. O time sai do texto do cadastro: competição com "Feminino" vai para o Feminino; com "Sub-20", "Sub-17" ou "Copinha", para a Base; o resto é do time principal. O próximo jogo, os cartões de resumo, os avisos e a agenda são só do time principal.

Quando um jogo existe nas duas fontes no mesmo dia, vale o da ESPN; a transmissão do Supabase é aproveitada se a ESPN não tiver.

## Rodar localmente

As funções em `api/` precisam da Vercel:

```bash
npx vercel dev
```

Para ver só o visual, sem os dados da ESPN, qualquer servidor estático serve:

```bash
python3 -m http.server 8000
```

## Design

As regras de visual e de texto do site (cores, fontes, cores de resultado, tom em português) estão em `.claude/skills/frontend-design/SKILL.md`. O Claude Code usa esse guia ao mexer no visual; vale também como referência para quem for editar à mão.
