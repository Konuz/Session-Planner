import { useVirtualizer } from '@tanstack/react-virtual'
import { CalendarCheck, Palette, RotateCcw, Search, Trash2 } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ConstellationPicker } from '../components/ConstellationPicker'
import { ObjectDetails } from '../components/ObjectDetails'
import { Range } from '../components/Range'
import { Select } from '../components/Select'
import { ScrambleText } from '../components/ScrambleText'
import { Thumb } from '../components/Thumb'
import { FavoriteButton } from '../components/FavoriteButton'
import { useFitToViewport } from '../components/fitToViewport'
import { useOutside } from '../components/TopBar'
import { CATALOGS, DEFAULT_ANNOTATION_COLORS, EXTRA_CATALOGS, displayName, matchesFilter, searchScore, TYPE_INFO, EMPTY_FILTER, type DSO, type ObjectType } from '../lib/catalog'
import { CONSTELLATION_PL } from '../lib/constellations'
import { fmtDuration, fmtNum, fmtSize, fmtTime } from '../lib/format'
import { thumbSourceInfo } from '../lib/thumbs'
import { useCatalog, useCatalogVisibility } from '../state/data'
import { useStore } from '../state/store'

const TYPES: ObjectType[] = ['G', 'EN', 'RN', 'DN', 'PN', 'SNR', 'OC', 'GC', 'CN', 'GG']
const SORTS = [
  { id: 'best', label: 'Najlepsze tej nocy' },
  { id: 'hours', label: 'Najdłużej widoczne' },
  { id: 'alt', label: 'Najwyżej' },
  { id: 'mag', label: 'Najjaśniejsze' },
  { id: 'size', label: 'Największe' },
  { id: 'name', label: 'Oznaczenie' },
] as const

const designationKeyCache = new Map<string, string>()
const designationKey = (id: string) => {
  let k = designationKeyCache.get(id)
  if (!k) {
    k = id.replace(/\d+/g, (d) => d.padStart(6, '0'))
    designationKeyCache.set(id, k)
  }
  return k
}

function AnnotationColorSettings() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useOutside(ref, () => setOpen(false), open)
  const colors = useStore((s) => s.annotationColors)
  const setColor = useStore((s) => s.setAnnotationColor)
  const resetColors = useStore((s) => s.resetAnnotationColors)

  return (
    <div ref={ref} className="annotation-color-settings">
      <button className="button ghost icon-button" title="Ustaw kolory adnotacji" aria-label="Ustaw kolory adnotacji" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Palette size={13} />
      </button>
      {open && (
        <div className="popover annotation-color-popover" role="group" aria-label="Kolory adnotacji">
          <div className="annotation-color-header">
            <span className="label">Kolory adnotacji</span>
            <button className="button small" onClick={resetColors}>Domyślne</button>
          </div>
          {(Object.keys(TYPE_INFO) as ObjectType[]).map((type) => (
            <label className="annotation-color-row" key={type}>
              <span>{TYPE_INFO[type].plural}</span>
              <input
                aria-label={`Kolor adnotacji: ${TYPE_INFO[type].plural}`}
                type="color"
                value={colors[type] ?? DEFAULT_ANNOTATION_COLORS[type]}
                onChange={(event) => setColor(type, event.target.value)}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

const EXTRA_IDS = EXTRA_CATALOGS.map((c) => c.id)
/** Klucz licznika obiektów z dowolnej rodziny „Inne”. */
const EXTRA_TOTAL = '__extra'

/** Przycisk „Inne”: lista rodzin katalogów spoza głównej listy (gromady HR23, odkrycia amatorów, Ced/RCW/Gum, Arp, HCG, WR). */
function ExtraCatalogFilter({ selected, counts, onChange }: { selected: string[]; counts: Record<string, number>; onChange: (catalogs: string[]) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  useOutside(ref, () => setOpen(false), open)
  useFitToViewport(listRef, open)
  const chosen = EXTRA_IDS.filter((id) => selected.includes(id))
  const all = chosen.length === EXTRA_IDS.length
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((c) => c !== id) : [...selected, id])
  return (
    <span ref={ref} className="annotation-color-settings" style={{ margin: 0 }}>
      <button className={`toggle-chip${chosen.length ? ' on' : ''}`} title="Katalogi spoza głównej listy" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Inne <span className="faint">{chosen.length && !all ? `${chosen.length}/${EXTRA_IDS.length}` : `(${counts[EXTRA_TOTAL] ?? 0})`}</span>
      </button>
      {open && (
        <div ref={listRef} className="popover type-filter" style={{ left: 0, right: 'auto' }} role="group" aria-label="Inne katalogi">
          <label>
            <input type="checkbox" checked={all} onChange={() => onChange(all ? selected.filter((c) => !EXTRA_IDS.includes(c)) : [...selected.filter((c) => !EXTRA_IDS.includes(c)), ...EXTRA_IDS])} />
            Wszystkie inne <span className="faint">({counts[EXTRA_TOTAL] ?? 0})</span>
          </label>
          {EXTRA_CATALOGS.map(({ id, label, title }) => (
            <label key={id} title={title}>
              <input type="checkbox" checked={selected.includes(id)} onChange={() => toggle(id)} />
              {label} <span className="faint">({counts[id] ?? 0})</span>
            </label>
          ))}
        </div>
      )}
    </span>
  )
}

export default function CatalogView() {
  const { catalog, error } = useCatalog()
  const vis = useCatalogVisibility()
  const annotationColors = useStore((s) => s.annotationColors)
  const filter = useStore((s) => s.filter)
  const setFilter = useStore((s) => s.setFilter)
  const sortBy = useStore((s) => s.sortBy)
  const setSort = useStore((s) => s.setSort)
  const thumbSource = useStore((s) => s.thumbSource)
  const thumbSurvey = thumbSourceInfo(thumbSource)
  const setThumbSource = useStore((s) => s.setThumbSource)
  const minVisibleMinutes = useStore((s) => s.minVisibleMinutes)
  const setMinVisibleMinutes = useStore((s) => s.setMinVisibleMinutes)
  const minAlt = useStore((s) => s.minAltDeg)
  const setMinAlt = useStore((s) => s.setMinAlt)
  const select = useStore((s) => s.select)
  const addToPlan = useStore((s) => s.addToPlan)
  const setTab = useStore((s) => s.setTab)
  const catalogPlanMode = useStore((s) => s.catalogPlanMode)
  const selectedIndex = useStore((s) => s.selectedIndex)
  const plan = useStore((s) => s.plan)
  const favoriteIds = useStore((s) => s.favoriteIds)
  const clearFavorites = useStore((s) => s.clearFavorites)
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const clearDialogRef = useRef<HTMLDialogElement>(null)
  const tz = useStore((s) => s.location.timeZone)
  const [details, setDetails] = useState(false)
  const [query, setQuery] = useState(filter.query)

  const nightDurationMs = vis?.nightDurationMs ?? 0
  const sliderMax = Math.max(0, Math.ceil(nightDurationMs / 60_000))
  const sliderValue = minVisibleMinutes === 'night' ? sliderMax : Math.min(minVisibleMinutes, sliderMax)
  const wholeNight = sliderMax > 0 && sliderValue === sliderMax
  // Wynik workera jest zapisany w Float32Array, więc próg zaokrąglamy tak samo.
  const minVisibleHours = sliderValue === 0 ? 0 : Math.fround(wholeNight ? nightDurationMs / 3_600_000 : sliderValue / 60)
  const visibleDurationLabel = sliderValue === 0 ? 'dowolna' : wholeNight ? 'Cała noc' : fmtDuration(sliderValue / 60)

  useEffect(() => {
    const id = setTimeout(() => setFilter({ query }), 180)
    return () => clearTimeout(id)
  }, [query, setFilter])

  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    if (catalog) for (const o of catalog) {
      for (const k of o.catalogs) c[k] = (c[k] ?? 0) + 1
      // Obiekty z przynajmniej jednej rodziny „Inne” (bez podwójnego liczenia, np. NGC 2244 = Collinder 99).
      if (o.catalogs.some((k) => EXTRA_IDS.includes(k))) c[EXTRA_TOTAL] = (c[EXTRA_TOTAL] ?? 0) + 1
    }
    return c
  }, [catalog])

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds])
  const activeFavoriteSet = onlyFavorites ? favoriteSet : null
  const planSet = useMemo(() => new Set(plan.map((p) => p.objectId)), [plan])

  const handleOpenCard = useCallback((o: DSO) => {
    if (catalogPlanMode) {
      select(o.i, false)
      addToPlan(o.i, o.id)
      if (catalogPlanMode === 'single') setTab('planner')
    } else {
      select(o.i, true)
      setDetails(true)
    }
  }, [catalogPlanMode, select, addToPlan, setTab])

  const list = useMemo(() => {
    if (!catalog) return []
    const out: DSO[] = []
    for (const o of catalog) {
      if (activeFavoriteSet && !activeFavoriteSet.has(o.id)) continue
      if (!matchesFilter(o, filter)) continue
      if (vis && vis.hours[o.i] < minVisibleHours) continue
      out.push(o)
    }
    const h = vis?.hours
    const a = vis?.maxAlt
    const score = (o: DSO) => {
      // „Najlepsze”: godziny powyżej limitu, premia za jasność i rozmiar (łatwiejsze cele wyżej).
      const hours = h ? h[o.i] : 0
      const bright = o.mag !== null ? Math.max(0, 14 - o.mag) / 14 : o.type === 'DN' ? 0.15 : 0.3
      const size = Math.min(1, Math.log10(1 + o.majArcmin) / 2)
      return hours * (0.6 + bright * 0.8 + size * 0.6)
    }
    if (filter.query) return out
      .map((o) => ({ o, score: searchScore(o, filter.query) }))
      .sort((x, y) => x.score - y.score)
      .map(({ o }) => o)
    switch (sortBy) {
      case 'best': return out.sort((x, y) => score(y) - score(x))
      case 'hours': return h ? out.sort((x, y) => h[y.i] - h[x.i]) : out
      case 'alt': return a ? out.sort((x, y) => a[y.i] - a[x.i]) : out
      case 'mag': return out.sort((x, y) => (x.mag ?? 99) - (y.mag ?? 99))
      case 'size': return out.sort((x, y) => y.majArcmin - x.majArcmin)
      case 'name': return out.sort((x, y) => designationKey(x.id).localeCompare(designationKey(y.id)))
    }
  }, [catalog, filter, sortBy, minVisibleHours, vis, activeFavoriteSet])

  const scrollRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1000)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // Co najmniej dwie karty w rzędzie (telefon); szerzej tyle kart po ≥ 196 px, ile się zmieści.
  const cols = Math.max(2, Math.floor((width + 14) / (196 + 14)))
  const cardW = (width - 14 * (cols - 1)) / cols
  const rowH = cardW + 118
  const rows = Math.ceil(list.length / cols)
  const virt = useVirtualizer({ count: rows, getScrollElement: () => scrollRef.current, estimateSize: () => rowH, overscan: 2 })
  useEffect(() => {
    virt.measure()
  }, [rowH, virt])
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [filter, sortBy, minVisibleHours, onlyFavorites])

  const toggleIn = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])
  const constellations = useMemo(() => Object.entries(CONSTELLATION_PL).sort((a, b) => a[1].localeCompare(b[1], 'pl')), [])

  return (
    <div className="catalog-layout">
      <aside className="card catalog-filters">
        <h2 className="panel-title">Filtry <span className="spacer" />
          <div className="catalog-filter-actions">
            <button className="button ghost icon-button" onClick={() => { setFilter(EMPTY_FILTER); setQuery('') }} title="Wyczyść filtry"><RotateCcw size={13} /></button>
            <AnnotationColorSettings />
          </div>
        </h2>
        <div className="catalog-filters-scroll">
        <div className="filter-group search-box">
          <Search size={15} />
          <input className="control" style={{ width: '100%' }} placeholder="Oznaczenie lub nazwa…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Szukaj w katalogu" />
        </div>
        <div className="filter-group">
          <span className="label">Katalog</span>
          <div className="chips">
            {CATALOGS.map((c) => (
              <button key={c.id} title={c.title} className={`toggle-chip${filter.catalogs.includes(c.id) ? ' on' : ''}`} onClick={() => setFilter({ catalogs: toggleIn(filter.catalogs, c.id) })}>
                {c.label} <span className="faint">({counts[c.id] ?? 0})</span>
              </button>
            ))}
            <ExtraCatalogFilter selected={filter.catalogs} counts={counts} onChange={(catalogs) => setFilter({ catalogs })} />
          </div>
        </div>
        <div className="filter-group">
          <span className="label">Rodzaj obiektu</span>
          <div className="chips">
            {TYPES.map((t) => (
              <button key={t} className={`toggle-chip${filter.types.includes(t) ? ' on' : ''}`} onClick={() => setFilter({ types: toggleIn(filter.types, t) })}>
                <span className="dot" style={{ background: annotationColors[t] ?? DEFAULT_ANNOTATION_COLORS[t] }} /> {TYPE_INFO[t].plural}
              </button>
            ))}
          </div>
        </div>
        <div className="filter-group">
          <span className="label">Gwiazdozbiór</span>
          <ConstellationPicker
            value={filter.constellation}
            onChange={(constellation) => setFilter({ constellation })}
            options={constellations.map(([abbr, name]) => ({ value: abbr, label: name }))}
            allValue=""
            allLabel="Wszystkie"
            ariaLabel="Gwiazdozbiór"
            buttonClassName="control catalog-constellation-select"
            showArrow
          />
        </div>
        <div className="filter-group">
          <span className="label">Jasność do {filter.maxMag === null ? 'dowolnej' : `${filter.maxMag} mag`}</span>
          <Range min={4} max={16} step={0.5} value={filter.maxMag ?? 16} onChange={(e) => setFilter({ maxMag: Number(e.target.value) >= 16 ? null : Number(e.target.value) })} style={{ width: '100%' }} />
        </div>
        <div className="filter-group">
          <span className="label">Rozmiar od {filter.minSizeArcmin}′</span>
          <Range min={0} max={120} step={1} value={filter.minSizeArcmin} onChange={(e) => setFilter({ minSizeArcmin: Number(e.target.value) })} style={{ width: '100%' }} />
        </div>
        <div className="filter-group">
          <span className="label">Limit wysokości {minAlt}°</span>
          <Range min={0} max={60} step={5} value={minAlt} onChange={(e) => setMinAlt(Number(e.target.value))} style={{ width: '100%' }} />
        </div>
        <div className="filter-group">
          <label className="label" htmlFor="catalog-visibility">Widoczność tej nocy · {visibleDurationLabel}</label>
          <Range id="catalog-visibility" min={0} max={sliderMax} step={1} value={sliderValue} disabled={sliderMax === 0}
            aria-valuetext={sliderValue === 0 ? 'Dowolna' : wholeNight ? visibleDurationLabel : `Co najmniej ${visibleDurationLabel}`}
            onChange={(e) => setMinVisibleMinutes(sliderMax > 0 && e.target.valueAsNumber === sliderMax ? 'night' : e.target.valueAsNumber)} style={{ width: '100%' }} />
        </div>
        </div>
      </aside>

      <section>
        {catalogPlanMode && <div className="catalog-plan-prompt">
          <span>{catalogPlanMode === 'single' ? 'Kliknij obiekt, aby dodać go do planu i wrócić.' : 'Klikaj obiekty, aby dodać je do planu bez opuszczania katalogu.'}</span>
          <button className="button small" onClick={() => setTab('planner')}>Wróć do planera ({plan.length})</button>
        </div>}
        <div className="catalog-head">
          <div className="kicker">Baza obiektów</div>
          <b className="mono" style={{ fontSize: 15 }}>{catalog ? list.length.toLocaleString('pl-PL') : '…'}</b>
          <span className="dim" style={{ fontSize: 13 }}>z {catalog?.length.toLocaleString('pl-PL') ?? '…'}</span>
          {!vis && catalog && <span className="dim mono" style={{ fontSize: 11 }}>· liczenie widoczności…</span>}
          {thumbSource !== 'dss2' && <span className="dim mono" style={{ fontSize: 11 }}>· miniatury {thumbSurvey.label} {thumbSurvey.credit}</span>}
          <span style={{ flex: 1 }} />
          {onlyFavorites && <button className="button ghost icon-button" style={{ color: 'var(--bad)' }} title="Wyczyść ulubione" aria-label="Wyczyść ulubione" disabled={favoriteIds.length === 0} onClick={() => clearDialogRef.current?.showModal()}><Trash2 size={17} aria-hidden="true" /></button>}
          <button className={`button small${onlyFavorites ? ' active' : ''}`} aria-pressed={onlyFavorites} onClick={() => setOnlyFavorites((value) => !value)}>
            Ulubione ({favoriteIds.length})
          </button>
          <Select
            className="control catalog-sort"
            value={thumbSource}
            ariaLabel="Źródło miniatur"
            align="right"
            title={thumbSource !== 'dss2' ? `${thumbSurvey.label} · ${thumbSurvey.credit}. Małe obiekty i niebo na południe od −16°: DSS2.` : 'Miniatury z DSS2 (ESA/MAST)'}
            options={[
              { value: 'dss2', label: 'Miniatury: DSS2' },
              { value: 'nsns', label: 'Miniatury: NSNS true-color' },
              { value: 'nsnsRgb', label: 'Miniatury: NSNS bez Hα' },
              { value: 'nsnsOhs', label: 'Miniatury: NSNS OHS' },
              { value: 'nsnsSho', label: 'Miniatury: NSNS SHO' },
            ]}
            onChange={(v) => setThumbSource(v as typeof thumbSource)}
          />
          <Select
            className="control catalog-sort"
            value={sortBy}
            ariaLabel="Sortowanie"
            align="right"
            disabled={!!filter.query}
            options={SORTS.map((s) => ({ value: s.id, label: s.label }))}
            onChange={(v) => setSort(v as typeof sortBy)}
          />
        </div>
        {error && <div className="card empty">Nie udało się wczytać katalogu: {error}</div>}
        <div ref={scrollRef} className="catalog-scroll">
          {catalog && list.length === 0 && <div className="empty">{onlyFavorites ? favoriteIds.length === 0 ? 'Nie masz jeszcze ulubionych. Dodaj obiekt sercem na zdjęciu lub w jego szczegółach.' : 'Brak ulubionych pasujących do filtrów.' : 'Brak obiektów spełniających filtry.'}</div>}
          <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
            {virt.getVirtualItems().map((row) => (
              <div key={row.key} className="obj-grid-row" style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${row.start}px)`, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                {list.slice(row.index * cols, row.index * cols + cols).map((o) => {
                  const hours = vis ? vis.hours[o.i] : null
                  const maxAlt = vis ? vis.maxAlt[o.i] : null
                  const inPlan = planSet.has(o.id)
                  return (
                    <CatalogCard
                      key={o.i}
                      o={o}
                      typeColor={annotationColors[o.type] ?? DEFAULT_ANNOTATION_COLORS[o.type]}
                      selected={o.i === selectedIndex}
                      inPlan={inPlan}
                      hours={hours}
                      maxAlt={maxAlt}
                      bestMs={vis ? vis.best[o.i] : null}
                      minAlt={minAlt}
                      tz={tz}
                      onOpen={handleOpenCard}
                    />
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </section>
      <dialog ref={clearDialogRef} className="favorites-confirm" aria-labelledby="clear-favorites-title" aria-describedby="clear-favorites-description">
        <form method="dialog">
          <h2 id="clear-favorites-title"><Trash2 size={18} aria-hidden="true" /> Wyczyścić ulubione?</h2>
          <p id="clear-favorites-description">Usuniesz wszystkie obiekty z listy ulubionych ({favoriteIds.length}). Obiekty pozostaną w katalogu i planie obserwacji.</p>
          <div className="favorites-confirm-actions">
            <button className="button" autoFocus>Anuluj</button>
            <button className="button favorite-remove" onClick={clearFavorites}>Usuń wszystkie</button>
          </div>
        </form>
      </dialog>
      {details && <ObjectDetails onClose={() => setDetails(false)} />}
    </div>
  )
}

interface CardProps {
  o: DSO
  typeColor: string
  selected: boolean
  inPlan: boolean
  hours: number | null
  maxAlt: number | null
  bestMs: number | null
  minAlt: number
  tz: string
  onOpen: (o: DSO) => void
}

/** Karta obiektu jak karta galerii konuzastro.pl: narożniki, ramka w cyjanie i rozszyfrowanie nazwy po najechaniu myszą. */
const CatalogCard = memo(function CatalogCard({ o, typeColor, selected, inPlan, hours, maxAlt, bestMs, minAlt, tz, onOpen }: CardProps) {
  const [hover, setHover] = useState(false)
  return (
    <div
      className={`obj-card corners${selected ? ' selected' : ''}`}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <Thumb object={o} />
      <FavoriteButton objectId={o.id} />
      <button type="button" className="obj-card-open" aria-label={`Otwórz ${o.id}`} onClick={() => onOpen(o)} />
      {inPlan && <span className="in-plan" title="W planie"><CalendarCheck size={14} /></span>}
      <div className="vis-bar" title={hours !== null ? `${fmtDuration(hours)} powyżej ${minAlt}°` : ''}>
        <div style={{ width: `${Math.min(100, ((hours ?? 0) / 10) * 100)}%` }} />
      </div>
      <div className="body">
        <div className="title">
          <b><ScrambleText text={o.id} trigger={hover} /></b>
          <span className="type-label" style={{ color: typeColor }}>{TYPE_INFO[o.type].short}</span>
        </div>
        <div className="name"><ScrambleText text={displayName(o) || CONSTELLATION_PL[o.con] || ''} trigger={hover} /></div>
        <div className="meta">
          <span>{o.mag !== null ? `${fmtNum(o.mag, 1)}m` : '-'} · {fmtSize(o.majArcmin, o.minArcmin)}</span>
          <span>{maxAlt !== null ? `${Math.round(Math.max(0, maxAlt))}°` : ''}</span>
        </div>
        <div className="meta">
          <span>{hours !== null ? (hours > 0 ? fmtDuration(hours) : 'niewidoczny') : '…'}</span>
          <span>{bestMs !== null && hours ? fmtTime(bestMs, tz) : ''}</span>
        </div>
      </div>
    </div>
  )
})
