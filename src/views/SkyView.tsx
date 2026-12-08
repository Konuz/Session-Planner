import { Pause, Play, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import { flushSync } from 'react-dom'
import { AltitudeChart } from '../components/AltitudeChart'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { FramingPanel } from '../components/FramingPanel'
import { LayersMenu } from '../components/LayersMenu'
import { ObjectDetails } from '../components/ObjectDetails'
import { MoonCard, ObjectCard, OpticsCard, WeatherCard } from '../components/SkyCards'
import { SkyDome } from '../components/SkyDome'
import { fmtTime } from '../lib/format'
import { useCatalog, useNight, useTime } from '../state/data'
import { useStore, type CenterMode } from '../state/store'

// Okno „Pozycja 3D” ładowane leniwie, ale bez Suspense: React 19 odsłania treść po pokazanym fallbacku najwcześniej
// 300 ms po nim, więc okno czekało tyle mimo pobranego modułu. Moduł zaczyna się ładować już przy wskazaniu przycisku.
let Space3DModal: ComponentType | null = null
let space3DLoading: Promise<void> | null = null
const loadSpace3D = () => space3DLoading ??= import('../components/space3d/Space3DModal').then(
  (m) => { Space3DModal = m.default },
  (error: unknown) => {
    space3DLoading = null
    Space3DModal = null
    throw error
  },
)

function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
}

// Odstęp kadru od dolnej krawędzi przyklejonego paska górnego po przewinięciu.
const REVEAL_GAP_PX = 8

/** Przewija stronę do karty środkowej, gdy zdjęcie kadru nie mieści się w całości na ekranie (na węższych ekranach
 *  karta stoi nad kartą obiektu z przyciskiem „Kadruj”). Na szerokim ekranie zwykle widać je obok, więc strona stoi.
 *  Cel liczony od początku dokumentu i od wysokości paska, nie od jego bieżącego położenia: pasek przykleja się tylko
 *  w obrębie #root (wysokość okna), więc niżej na stronie już go nie ma, a karta stoi tuż pod nim na górze strony. */
function revealCenter(card: HTMLElement | null) {
  if (!card) return
  const topbar = document.querySelector<HTMLElement>('.topbar')
  const view = (card.querySelector('.framing-view') ?? card).getBoundingClientRect()
  if (view.top >= Math.max(0, topbar?.getBoundingClientRect().bottom ?? 0) && view.bottom <= innerHeight) return
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const top = card.getBoundingClientRect().top + scrollY - (topbar?.offsetHeight ?? 0) - REVEAL_GAP_PX
  scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' })
}

const MODES: { id: CenterMode; label: string }[] = [
  { id: 'dome', label: 'Mapa nieba' },
]

/** Odtwarzanie przebiegu nocy na kopule (1 s ≈ 12 min). */
function PlaybackControls({ visible, playing, setPlaying }: { visible: boolean; playing: boolean; setPlaying: (playing: boolean) => void }) {
  const night = useNight()
  const time = useTime()
  const setTime = useStore((s) => s.setTime)
  const tz = useStore((s) => s.location.timeZone)
  const tRef = useRef(time)
  tRef.current = time
  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = now - last
      last = now
      let t = tRef.current + dt * 720
      if (t > night.endMs) t = night.startMs
      setTime(t)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, night, setTime])
  if (!visible) return null
  return (
    <div style={{ display: 'contents' }}>
      <button className="button small icon-button" title={playing ? 'Zatrzymaj' : 'Odtwórz noc'} onClick={() => setPlaying(!playing)}>
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </button>
      <button className="button small icon-button" title="Wróć do bieżącej chwili" onClick={() => { setPlaying(false); setTime(null) }}>
        <RotateCcw size={14} />
      </button>
      <span className="mono" style={{ fontSize: 12, minWidth: 44 }}>{fmtTime(time, tz)}</span>
      <LayersMenu />
    </div>
  )
}

export function SkyView() {
  const mode = useStore((s) => s.centerMode)
  const setMode = useStore((s) => s.setCenterMode)
  const selectedIndex = useStore((s) => s.selectedIndex)
  const select = useStore((s) => s.select)
  const { catalog } = useCatalog()
  const [details, setDetails] = useState(false)
  const centerRef = useRef<HTMLElement>(null)
  // Kadr renderowany od razu (flushSync), żeby przewinąć do jego rzeczywistego położenia i wysokości.
  const openFraming = useCallback(() => {
    flushSync(() => setMode('framing'))
    revealCenter(centerRef.current)
  }, [setMode])
  const [playing, setPlaying] = useState(false)
  const space3DOpen = useStore((s) => s.space3DOpen)
  const setSpace3DOpen = useStore((s) => s.setSpace3DOpen)
  const freeRoam = useStore((s) => s.freeField !== null)
  const setFramePinned = useStore((s) => s.setFramePinned)
  // Poza kopułą ramki nie da się przeciągać: przejście do kadrowania przypina ją (miniatura pokazuje bieżące pole).
  useEffect(() => { if (mode !== 'dome') setFramePinned(true) }, [mode, setFramePinned])

  // Okno „Pozycja 3D” zasłania kopułę: odtwarzanie nocy nie powinno jej przerysowywać w tle.
  useEffect(() => { if (space3DOpen) setPlaying(false) }, [space3DOpen])
  const [space3DReady, setSpace3DReady] = useState(() => Space3DModal !== null)
  const [space3DError, setSpace3DError] = useState(false)
  const [space3DAttempt, setSpace3DAttempt] = useState(0)
  useEffect(() => {
    if (!space3DOpen || space3DReady) return
    let live = true
    setSpace3DError(false)
    void loadSpace3D().then(
      () => { if (live) setSpace3DReady(true) },
      () => { if (live) setSpace3DError(true) },
    )
    return () => { live = false }
  }, [space3DOpen, space3DReady, space3DAttempt])
  const retrySpace3D = () => {
    space3DLoading = null
    if (space3DError) Space3DModal = null
    setSpace3DError(false)
    setSpace3DReady(Space3DModal !== null)
    setSpace3DAttempt((n) => n + 1)
  }

  // Pierwsze uruchomienie: M 51 jak w prototypie.
  useEffect(() => {
    if (catalog && selectedIndex === null) {
      const m51 = catalog.find((o) => o.id === 'M 51')
      if (m51) select(m51.i, false)
    }
  }, [catalog, selectedIndex, select])

  return (
    <>
      <div className="sky-grid">
        <div className="col">
          <ObjectCard onDetails={() => setDetails(true)} onFrame={openFraming} />
          <MoonCard />
        </div>
        <section ref={centerRef} className="card sky-center">
          {mode === 'dome' && <SkyDome playing={playing} />}
          {mode === 'framing' && <FramingPanel />}
          <div className="sky-toolbar">
            {MODES.map(({ id, label }) => (
              <button key={id} className={`button small${mode === id ? ' active' : ''}`} onClick={() => setMode(id)}>
                {label}
              </button>
            ))}
            <button className={`button small${space3DOpen ? ' active' : ''}`} data-space3d-opener disabled={freeRoam} title={freeRoam ? 'Mapa galaktyki wymaga wybranego obiektu' : undefined} onPointerEnter={() => void loadSpace3D().catch(() => {})} onFocus={() => void loadSpace3D().catch(() => {})} onClick={() => setSpace3DOpen(true)}>Mapa galaktyki</button>
            <PlaybackControls visible={mode === 'dome'} playing={playing} setPlaying={setPlaying} />
          </div>
        </section>
        <div className="col">
          <WeatherCard />
          <OpticsCard />
        </div>
        <AltitudeChart />
      </div>
      {details && <ObjectDetails onClose={() => setDetails(false)} />}
      {space3DOpen && (
        <ErrorBoundary key={space3DAttempt} fallback={(error) => {
          const noWebgl = !hasWebGL2() || /webgl/i.test(error.message)
          return (
            <div className="observatory" role="alertdialog" aria-label="Pozycja 3D niedostępna">
              <div className="empty">
                {noWebgl
                  ? 'Widok 3D nie działa w tej przeglądarce (wymaga WebGL).'
                  : 'Nie udało się uruchomić widoku 3D.'}{' '}
                {!noWebgl && <button className="button small" onClick={retrySpace3D}>Ponów</button>}{' '}
                <button className="button small" onClick={() => setSpace3DOpen(false)}>Zamknij</button>
              </div>
            </div>
          )
        }}>
          {space3DError ? (
            <div className="observatory" role="alertdialog" aria-label="Błąd ładowania widoku 3D">
              <div className="empty">
                Nie udało się wczytać modułu widoku 3D.{' '}
                <button className="button small" onClick={retrySpace3D}>Ponów</button>{' '}
                <button className="button small" onClick={() => setSpace3DOpen(false)}>Zamknij</button>
              </div>
            </div>
          ) : (
            space3DReady && Space3DModal && <Space3DModal />
          )}
        </ErrorBoundary>
      )}
    </>
  )
}
