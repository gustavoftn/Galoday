import { useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import './glass.css'
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassCard, GlassTabs } from '@/components/liquid-glass'
import { GlassSelect } from '@/components/liquid-glass/glass-select'

/** Lê algo do DOM do site e atualiza quando o script.js mexe na página. */
function useDom<T>(read: () => T): T {
  const [v, setV] = useState(read)
  useEffect(() => {
    const o = new MutationObserver(() => setV(read))
    o.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
    return () => o.disconnect()
  }, [])
  return v
}
const $ = (s: string) => document.querySelector(s) as HTMLElement | null

/** Os ícones do menu do site, reaproveitados. */
function navIcon(view: string): ReactNode {
  const svg = $(`.nav-item[data-view="${view}"] svg`)
  return svg ? <span className="contents" dangerouslySetInnerHTML={{ __html: svg.outerHTML.replace('<svg', '<svg fill="currentColor"') }} /> : null
}

type View = 'calendar' | 'list' | 'standings' | 'performance'
function useView() {
  return useDom(() => (($('.nav-item.active') as HTMLElement | null)?.dataset.view ?? 'calendar') as View)
}
const goTo = (v: string) => $(`.nav-item[data-view="${v}"]`)?.click()

function SideNav() {
  const view = useView()
  return (
    <GlassTabs aria-label="Seções" orientation="vertical" size="lg" value={view} onValueChange={goTo}
      options={[
        { value: 'calendar', label: 'Calendário', icon: navIcon('calendar') },
        { value: 'list', label: 'Lista de jogos', icon: navIcon('list') },
        { value: 'standings', label: 'Classificação', icon: navIcon('standings') },
        { value: 'performance', label: 'Aproveitamento', icon: navIcon('performance') },
      ]} />
  )
}

function TabBar() {
  const view = useView()
  return (
    <GlassTabs aria-label="Seções" size="md" className="!bg-[#dcd8d4] dark:!bg-[#262626]" value={view} onValueChange={goTo}
      options={[
        { value: 'calendar', label: 'Calendário' },
        { value: 'list', label: 'Jogos' },
        { value: 'standings', label: 'Tabela' },
        { value: 'performance', label: 'Desempenho' },
      ]} />
  )
}

const Sun = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
const Moon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>
const Left = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
const Right = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>

function ThemeButton() {
  const light = useDom(() => document.documentElement.dataset.theme === 'light')
  return (
    <GlassButton className="w-10 !px-0" aria-label={light ? 'Ativar modo escuro' : 'Ativar modo claro'}
      icon={light ? <Moon /> : <Sun />} onClick={() => $('#themeBtn')?.click()} />
  )
}

function HeroCard() {
  const text = useDom(() => $('#nextMatchWhen')?.textContent?.trim() ?? '')
  if (!text) return null
  const [when, tv] = text.split(' · Onde assistir: ')
  return (
    <GlassCard className="w-52 p-4 text-white" tint={0.35}>
      <p className="text-[11px] font-bold tracking-[.06em] opacity-75">PRÓXIMO JOGO</p>
      <p className="mt-1 text-[24px] leading-tight font-extrabold" style={{ fontFamily: 'Manrope, sans-serif' }}>{when}</p>
      {tv && <p className="mt-2 text-[13px] leading-snug font-semibold opacity-80">Na {tv.replace(', ', ' e no ')}</p>}
    </GlassCard>
  )
}

function IcsButton() {
  const show = useDom(() => !!$('#icsBtn') && !$('#icsBtn')!.classList.contains('hidden'))
  if (!show) return null
  return (
    <GlassButton material="tinted" className="bg-white text-neutral-950" onClick={() => $('#icsBtn')?.click()}>
      Adicionar jogos à agenda
    </GlassButton>
  )
}

function useNativeSelect(id: string) {
  const options = useDom(() => JSON.stringify([...(($('#' + id) as HTMLSelectElement | null)?.options ?? [])].map((o) => ({ value: o.value, label: o.text }))))
  const value = useDom(() => ($('#' + id) as HTMLSelectElement | null)?.value ?? 'all')
  const [v, setV] = useState(value)
  const change = (nv: string | null) => {
    const el = $('#' + id) as HTMLSelectElement
    el.value = nv ?? 'all'
    el.dispatchEvent(new Event('change', { bubbles: true }))
    setV(el.value)
  }
  return { options: JSON.parse(options) as { value: string; label: string }[], value: v, change }
}

function Filters() {
  const comp = useNativeSelect('competitionFilter')
  const status = useNativeSelect('statusFilter')
  return (
    <>
      <GlassSelect label="Competição" options={comp.options} value={comp.value} onValueChange={comp.change} />
      <GlassSelect label="Situação" options={status.options} value={status.value} onValueChange={status.change} />
    </>
  )
}

function MonthNav() {
  return (
    <GlassButtonGroup aria-label="Navegar pelos meses">
      <GlassButtonGroupItem aria-label="Mês anterior" onClick={() => $('#prevMonth')?.click()}><Left /></GlassButtonGroupItem>
      <GlassButtonGroupItem onClick={() => $('#todayBtn')?.click()}>Hoje</GlassButtonGroupItem>
      <GlassButtonGroupItem aria-label="Próximo mês" onClick={() => $('#nextMonth')?.click()}><Right /></GlassButtonGroupItem>
    </GlassButtonGroup>
  )
}

function App() {
  const at = (id: string, node: ReactNode) => createPortal(node, document.getElementById(id)!)
  return (
    <>
      {at('lg-nav', <SideNav />)}
      {at('lg-tabbar', <TabBar />)}
      {at('lg-theme', <ThemeButton />)}
      {at('lg-hero-card', <HeroCard />)}
      {at('lg-ics', <IcsButton />)}
      {at('lg-filters', <Filters />)}
      {at('lg-month', <MonthNav />)}
    </>
  )
}

createRoot(document.body.appendChild(document.createElement('div'))).render(<App />)
