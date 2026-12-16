---
name: frontend-design
description: Galo Day's design guide for any UI work in this repo (new views, components, restyles, modals, empty states, copy). Use it instead of the generic frontend-design plugin when building or changing anything a Galo Day user sees. It covers the brand tokens, type, match-result colors, pt-BR copy voice, and the general design discipline from the original plugin.
license: Apache-2.0. Adapted from Anthropic's frontend-design plugin; complete terms in LICENSE.txt.
---

# Frontend Design: Galo Day edition

Galo Day (GALO DAY.) is a match calendar for fans of Clube Atlético Mineiro: fixtures, results, standings and performance per competition, in Brazilian Portuguese. It is a static site (`index.html`, `style.css`, `script.js`) on Vercel, with serverless functions in `api/` pulling data from ESPN and Supabase.

You are not inventing an identity here: the brand exists. Your job is to extend it so every new screen looks like it was always part of the site, while keeping the design discipline of the original plugin (the second half of this file). **When the brand rules below conflict with the general guidance, the brand rules win.** When the person's own request conflicts with either, the request wins.

## Who it's for

Atleticanos checking "when is the next game, against whom, on which competition, and how did we do". They often open it on a phone, shortly before or after a match. The site has to answer that in one glance. Data comes first, decoration second.

## Brand tokens

Always use the CSS custom properties from `style.css`; never hard-code a new grey. The site has a dark and a light theme. The light one is the `[data-theme="light"]` block near the end of `style.css`; an inline script in `<head>` and `temaDoSite()` in `script.js` set `data-theme` on `<html>` from the header switch (Claro and Escuro, saved in `localStorage` as `tema`; with no saved choice the site is dark, whatever the device theme; Gustavo asked for that in Dec 2026). Switching plays a circular reveal from the button (View Transitions) and spins the icon; both respect `prefers-reduced-motion`. When you add a hard-coded color, check it in both themes and add a light override there if needed. The values in the table below are the dark ones.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#101010` | page background |
| `--panel` | `#181818` | cards, panels |
| `--panel-2` | `#202020` | inputs, secondary surfaces |
| `--line` | `#2c2c2c` | borders, dividers |
| `--text` | `#f4f4f4` | primary text |
| `--muted` | `#969696` | secondary text, labels |
| `--red` | `#d71920` | the one brand accent |
| `--red-dark` | `#8f1117` | pressed state |
| `--green` | `#31b36b` | connection / "live" dot only |

The club is alvinegro: **black and white carry the identity**, red is the Galo Day accent. Spend red sparingly and on meaning, not decoration: the brand dot in "GALO DAY.", hover border on controls, the primary action. If a screen has red in more than two or three places, take some out. Calendar days with a match show the opponent crest (or a 3-letter abbreviation) plus the score or time, with a 3px bottom bar in the result color (grey `--muted` for upcoming); today is a white filled circle on the day number. No red dots. The active nav state is bold text with a 2px white underline, not red.

### Match-result colors (semantic, never decorative)

| Result | Border / bar | Text | Label |
|---|---|---|---|
| Win | `#22c55e` | `#4ade80` | Vitória |
| Draw | `#eab308` | `#facc15` | Empate |
| Loss | `#ef4444` | `#f87171` | Derrota |

Results are shown with a 4px left border on the match row/card plus a pill badge at 15% alpha of the same hue. Never use these three colors for anything other than results or performance tiers, and never rely on color alone: the word (Vitória/Empate/Derrota) or the score is always present. In CSS use the tokens `--win`, `--draw`, `--loss` (borders, bars) and `--win-text`, `--draw-text`, `--loss-text` (text).

### Extended tokens

Besides the table above, `style.css` defines `--panel-3` (calendar days, inner rows), `--sidebar` (top bar and bottom tab bar background), `--hover` (hover and active backgrounds), `--line-2` (borders of inputs and buttons), `--text-2` (secondary strong text), `--muted-2` (tertiary text), `--scheduled` / `--scheduled-text`, and `--notice-bg` / `--notice-line` / `--notice-text`. Use them in new rules instead of new hex values.

## Typography

- **Manrope** (800, sometimes 700) for display: h1, h2, scores, big numbers, percentages, the brand mark. Headlines use negative tracking (h1 is `letter-spacing:-1.4px`, `clamp(27px,3vw,38px)`).
- **DM Sans** (400 to 800) for everything else: body, buttons, tables, labels.
- Both are already loaded from Google Fonts in `index.html`. Do not add a third family. Do not introduce a monospace face for numbers; use `font-variant-numeric: tabular-nums` on DM Sans where columns of numbers must align (standings, stats).
- Small data labels (filter labels, stat names such as `PARTIDAS ENCONTRADAS`, `dt` in stats) are uppercase DM Sans 800 at 11px with `.06em` tracking. That is an established brand pattern for **data labels on controls and stat tiles**; keep it there. Don't add a caps eyebrow above headings; the only one left is "PARTIDAS DO DIA", whose heading is just a date.
- No text below 11px anywhere (the player names on the lineup pitch are the only exception, at 9–10px).

## Shape, space and elements

- Radii: 12px for panels and cards, 9–10px for nav items and match rows, 7–8px for buttons, inputs and calendar days, 999px for pills and badges, 50% for crests and dots. Pick from this scale by hierarchy; don't invent new values.
- Borders do the structural work: 1px `--line`. Shadows are rare (the red primary button glow `0 7px 18px #d719202b` is the only notable one).
- Brand mark: a "G" in Manrope 800 inside a 2px outlined rounded square, `transform: skew(-5deg)`. The slight forward lean is the brand's only gesture of motion; you may reuse that skew for one emphatic element per screen, not more. On the main page that element is "Galo" in the h1: black text in a white block with the same skew and 8px radius (red there was rejected in December 2026).
- Team crests sit in circles. `escudo.png` is the Atlético crest; use it as an image, never redraw or recolor it.
- The next match is shown as a ticket at the top of the page, graphite (`--t-bg` #242424) in the dark theme and white in the light theme (Gustavo found pure black too dark, Dec 2026); its colors are the `--t-*` tokens in `style.css`: the match on the left, a stub with date, time, venue and a white striped barcode on the right (below on mobile), split by a dashed perforation with half-circle notches. No white stub: an earlier version with a white stub was rejected. It is the site's one memorable element. Don't create a second one; new views use plain panels.
- Page background: wide vertical bands, 140px each, at about 2% contrast, like the mowing stripes of a pitch (a `repeating-linear-gradient` on `body` in `style.css`). Keep the bands wide and nearly invisible. Never put drawings, thin lines or detailed patterns behind text: an earlier pitch-line background was removed because it hurt readability.
- Layout: a sticky top bar (brand, the four view tabs, connection status) over the main column (max 1600px, padding 38px 46px). The connection status shows only while loading or on error. At 900px and below the four views become a tab bar fixed to the bottom of the screen (icon above label), respecting the iPhone safe area. Every new view must work at 360px wide.
- Standings: zones (Libertadores, Pré-Libertadores, Sul-Americana, Rebaixamento) are marked by a 3px bar beside the position, in white and grey styles explained by a legend, never in red or result colors. Atlético's row is highlighted in neutral grey, not red. The zone ranges live in `ZONAS` in `script.js`; check them every season.
- Icons: the nav uses solid inline SVGs on a 24×24 viewBox, filled with `currentColor` (simple blocks: calendar, stacked rows, bars of decreasing length, pie). Chosen in December 2026. Follow that style; don't add an icon library.

## Writing (pt-BR)

- All UI text is Brazilian Portuguese, sentence case for sentences and buttons ("Atualizar jogos", "Lista de jogos"). Use the vocabulary fans use: "Galo", "jogo", "partida", "rodada", "aproveitamento", "classificação", "mandante/visitante".
- Matches are written `Atlético x Cruzeiro`, with a lowercase `x`, never "vs".
- Dates and times in pt-BR format and Brasília time (`America/Sao_Paulo`): "dom, 14 dez · 16h00" style, 24-hour clock. Always format times with `localTime()` in `script.js`, which returns "16h00"; never "16:00".
- Status labels already exist in `script.js` (Agendado, Horário definido, Ao vivo, Intervalo, Encerrado…). Reuse them; never create a second name for the same state.
- Errors say what failed and what to do, without apology: "Não foi possível carregar a escalação. Tente atualizar em alguns minutos." Empty states point to the next action: "Nenhuma partida encontrada neste período. Mude o filtro de competição."
- The product name is written "Galo Day" (two words) everywhere in text; the logo sets it as "GALO DAY.".
- Tone: a knowledgeable fan friend, plain and direct. No hype, no emojis in the interface.

## Before you ship a Galo Day change

1. 360px mobile and desktop checked; take screenshots if you can.
2. Visible keyboard focus on every new control, and `prefers-reduced-motion` respected.
3. Contrast of text on `--panel` meets WCAG AA.
4. Red used only where it means something; result colors only for results.
5. Copy is pt-BR, consistent with existing labels.

---

# General design discipline (from the original plugin)

The rest of this file is the original frontend-design guidance, kept because it still applies to how you think and build. For anything inside Galo Day, the brand section above decides palette, type and voice. Use the "be distinctive" advice for the one memorable element of a new view, not to restyle the brand.

## Ground your designs in the subject matter

The subject here is football fandom in Belo Horizonte: fixtures, scorelines, tables, the Galo, the Mineirão. That world (matchday rituals, scoreboards, team sheets, the alvinegro stripes) is where distinctive choices for a new view should come from, not generic dashboard patterns.

## Design principles

Open each view with the most characteristic thing in it. On the calendar, it's the next match; on standings, Atlético's row and position; on performance, the percentage. A big number with a small label, supporting stats and a gradient accent is the default treatment; the summary cards already use it, so don't repeat it on every new view.

Visual structure is information. Borders, numbering, labels and dividers should encode something about the content. Numbered markers are fine for actual sequences (rounds, table positions), not as decoration.

Use non-user-triggered motion sparingly. One orchestrated moment beats scattered effects; fade-and-slide-up on every section and hover lifts on every card read as generated. Motion that answers a person's action (opening a match modal, switching views) is welcome when it shows what changed. A live match indicator is a legitimate place for a subtle pulse.

## Process: plan, review, build, critique

Before writing code for a new view or component, sketch a short plan: which existing tokens it uses, the layout (a one-sentence description plus an ASCII wireframe), and the one element that will make it memorable. Then review the plan against this guide: if any part reads like a generic default rather than something for Galo Day, revise it and say what changed.

When writing CSS, watch selector specificity. `style.css` is dense and has later overrides (light theme, mobile); put new rules for both themes next to each other and check they don't cancel existing ones.

## Restraint and self-critique

Spend boldness in one place, keep everything around it quiet. Build to a quality floor without announcing it: responsive to mobile, visible focus, reduced motion respected, accessible contrast. Critique your own work with screenshots where the environment allows. Before finishing, remove one accessory.

## More on writing in design

Words exist to make the interface easier to understand and use. Name things by what fans understand, not by how the system is built: a fan sees "Escalação", not "ESPN lineup payload". An action keeps the same name through the flow: if the button says "Atualizar jogos", the confirmation says "Jogos atualizados". Each written element does one job.
