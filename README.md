# Galo Day

Calendário de jogos do Atlético-MG: próximos jogos, resultados, classificação do Brasileirão e aproveitamento por competição, sempre no horário de Brasília.

Site: https://galoday.vercel.app

## Como funciona

É um site estático (HTML, CSS e JavaScript puros, sem etapa de build) publicado na Vercel, com duas funções serverless em `api/`.

| Arquivo | O que faz |
|---|---|
| `index.html` | Estrutura da página e tags de compartilhamento |
| `style.css` | Todo o visual, com as cores do tema em variáveis CSS (escuro e claro) |
| `script.js` | Busca os dados, desenha o calendário, a lista, a classificação, o aproveitamento e a janela de detalhes; gera o arquivo de agenda (.ics) |
| `theme.js` | Alterna entre tema escuro e claro e guarda a escolha |
| `api/football.js` | Busca na ESPN os jogos do Galo (Brasileirão, Copa do Brasil, Libertadores e Sul-Americana) e a classificação |
| `api/jogo.js` | Busca na ESPN os detalhes de um jogo (escalações, transmissão, estádio) |
| `manifest.webmanifest`, `icon-*.png`, `apple-touch-icon.png` | Permitem instalar o site como app na tela inicial |
| `og-image.png` | Imagem que aparece ao compartilhar o link |

## De onde vêm os dados

- **ESPN** (pela função `api/football.js`): calendário, placares e classificação. A resposta fica em cache por 5 minutos, ou 30 segundos quando há jogo em andamento.
- **Supabase**, tabela `jogos_manuais`: jogos cadastrados à mão, para quando a ESPN não tem a partida ou a transmissão. Campos usados: `data`, `horario`, `mandante`, `visitante`, `competicao`, `status`, `gols_mandante`, `gols_visitante`, `estadio`, `transmissao` (canais separados por vírgula).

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

## Branch de teste: Liquid Glass

Nesta branch (`teste-liquid-glass`) os controles do site usam os componentes de vidro do [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) (licença MIT, em `src/components/liquid-glass/`). Como o kit é feito em React, o site passa a ter um passo de build com Vite:

- os arquivos do site foram para `public/` e continuam iguais;
- `src/main.tsx` coloca os controles de vidro por cima dos originais, que ficam escondidos e continuam fazendo o trabalho;
- `src/glass.css` carrega o `style.css` do site e o Tailwind do kit.

Para rodar localmente: `npm install` e depois `npm run dev`. A Vercel detecta o Vite e roda `npm run build` sozinha.
