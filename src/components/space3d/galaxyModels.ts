// Modele i tekstury sceny „Pozycja 3D” (three.js): Droga Mleczna, galaktyki Grupy Lokalnej i podpisy.
import * as THREE from 'three'
import { galacticVector, type Vec3 } from '../../lib/astro'
import type { DSO } from '../../lib/catalog'
import { scenePosition, toScene } from '../../lib/space3d'
import type { ConstellationStar } from './spaceSettings'

export const MILKY_WAY_DIAMETER_LY = 100_000
export type GalaxyProfile = {
  kind: 'spiral' | 'flocculent' | 'elliptical' | 'irregular'
  label: string
  axisRatio: number
  core: number
  bar?: boolean
  /** Galaktyki nieregularne: PA poprzeczki na niebie (bez niego poprzeczka leży wzdłuż osi wielkiej). */
  barPa?: number
  /** Galaktyki nieregularne: długość poprzeczki w jednostkach modelu (średnica = 100). */
  barLength?: number
  knots?: number
  /** Podpis polską nazwą z katalogu zamiast oznaczenia (oznaczenia Obłoków Magellana, np. ESO 56-115, nic nie mówią). */
  named?: boolean
}

// Typy: https://ned.ipac.caltech.edu/level5/Mateo/table1.html
// M33: https://www.nao.ac.jp/en/gallery/weekly/2017/20170307-subaru.html
// M33: zgrubienie ok. 3 % światła w podczerwieni (Kam i in. 2015, za https://arxiv.org/abs/1902.07222).
// LMC: poprzeczka o półosi 2,13 kpc w PA 121° (Rathore i in. 2025, https://doi.org/10.3847/1538-4357/ad93ae).
// Leo I, WLM, NGC 3109, Sextans A: typ z RC3 (de Vaucouleurs i in. 1991, VizieR VII/155), spłaszczenie 1 − ε
// z McConnachie 2012 (AJ 144, 4; VizieR J/AJ/144/4). NGC 3109 i Sextans A należą do podgrupy NGC 3109 tuż za
// Grupą Lokalną, ale leżą w warstwie „Grupa Lokalna (do 5 mln lś)” suwaka galaktyk.
// Parametry rozkładu gwiazd są ilustracją morfologii, nie rekonstrukcją pojedynczych gwiazd.
export const LOCAL_GROUP_SHAPES: Record<string, GalaxyProfile> = {
  'M 31': { kind: 'spiral', label: 'Sb - spiralna, duże zgrubienie i pierścień', axisRatio: 1, core: 0.28, bar: true },
  'M 33': { kind: 'flocculent', label: 'Scd - spiralna, luźne i poszarpane ramiona', axisRatio: 1, core: 0.03 },
  // Poprzeczka 4,26 kpc przy średnicy z katalogu (646′, 161 tys. lś ≈ 9,3 kpc) to 46 j. modelu.
  'ESO 56-115': { kind: 'irregular', label: 'SBm - Magellanowa, poprzeczka i obszary gwiazdotwórcze', axisRatio: 0.85, core: 0, bar: true, barPa: 121, barLength: 46, knots: 8, named: true },
  'M 32': { kind: 'elliptical', label: 'cE2 - zwarta eliptyczna', axisRatio: 0.8, core: 0.65 },
  'M 110': { kind: 'elliptical', label: 'dE5 - karłowata eliptyczna', axisRatio: 0.5, core: 0.12 },
  'NGC 147': { kind: 'elliptical', label: 'dE5 - rozproszona eliptyczna', axisRatio: 0.5, core: 0 },
  'NGC 185': { kind: 'elliptical', label: 'dE3 - karłowata eliptyczna', axisRatio: 0.7, core: 0.2 },
  'NGC 292': { kind: 'irregular', label: 'SMC - nieregularna, poprzeczka i skrzydło', axisRatio: 0.5, core: 0, bar: true, knots: 7, named: true },
  'NGC 6822': { kind: 'irregular', label: 'IBm - nieregularna z poprzeczką', axisRatio: 0.7, core: 0, bar: true, knots: 6 },
  'IC 10': { kind: 'irregular', label: 'dIrr - nieregularna, intensywne tworzenie gwiazd', axisRatio: 0.8, core: 0, knots: 16 },
  'IC 1613': { kind: 'irregular', label: 'dIrr - rozproszona nieregularna', axisRatio: 0.8, core: 0, knots: 5 },
  // Leo I: RC3 dE3, dSph bez jądra; ε = 0,21.
  'UGC 5470': { kind: 'elliptical', label: 'dE3 - karłowata sferoidalna (Leo I)', axisRatio: 0.79, core: 0 },
  // WLM: RC3 IB(s)m, mocno wydłużona; ε = 0,65.
  'PGC 143': { kind: 'irregular', label: 'IB(s)m - wydłużona nieregularna z poprzeczką (WLM)', axisRatio: 0.35, core: 0, bar: true, knots: 6 },
  // NGC 3109: RC3 SB(s)m widziana z boku; ε = 0,82.
  'NGC 3109': { kind: 'irregular', label: 'SB(s)m - Magellanowa, widziana z boku', axisRatio: 0.18, core: 0, bar: true, knots: 6 },
  // Sextans A: RC3 IBm, prawie okrągła; ε = 0,17.
  'PGC 29653': { kind: 'irregular', label: 'IBm - nieregularna z poprzeczką (Sextans A)', axisRatio: 0.83, core: 0, bar: true, knots: 8 },
}

export type StarNameLayout = { group: THREE.Group; root: HTMLDivElement; anchors: { position: THREE.Vector3; el: HTMLSpanElement; width: number; height: number }[]; connectors: THREE.BufferAttribute }

/** Galaktyczne (x ku centrum, y ku l = 90°, z ku biegunowi N) → three.js (y w górę). */
export const toThree = (g: Vec3) => new THREE.Vector3(...toScene(g))

/** Położenie w scenie: Droga Mleczna liniowo (1 j. = 1000 lś), dalsze obiekty w skali log. od centrum Galaktyki. */
export function position(o: Pick<DSO, 'raDeg' | 'decDeg'>, distLy: number): THREE.Vector3 {
  return new THREE.Vector3(...scenePosition(o, distLy))
}

/**
 * Gęstość Drogi Mlecznej zależna od odległości kamery od jej centrum (j. sceny). Z daleka średnia gęstość dysku
 * (punkty na j.² widoku z góry) jest między modelami M31 (36 tys. punktów na 220 j.: ok. 0,9) i M33 (8,8 tys. na 50 j.:
 * ok. 4,5), czyli ok. 2; z bliska (do 150 j., kadry zakładki Droga Mleczna) punktów jest 7 razy więcej niż
 * w dawnym stałym modelu (85 tys.).
 * Model ma MILKY_WAY_MAX_POINTS punktów, a populacje są losowane punkt po punkcie, więc początek bufora (drawRange)
 * jest równomierną próbką całej galaktyki: zmiana liczby nie przebudowuje geometrii.
 */
export const MILKY_WAY_MAX_POINTS = 600_000
/** Punkty liczone od razu przy tworzeniu sceny (tyle co dawny stały model, ok. 80 ms); reszta w wolnych chwilach. */
const MILKY_WAY_START_POINTS = 85_000
const MILKY_WAY_FAR = { distance: 1200, points: 16_000 }
const MILKY_WAY_NEAR = { distance: 150, points: MILKY_WAY_MAX_POINTS }

/** Bliskość kamery do Drogi Mlecznej: 0 z daleka (≥ 1200 j.), 1 z bliska (≤ 150 j.), liniowo w log. odległości.
 *  Dla galaktyk Grupy Lokalnej odległość w jednostkach modelu (odległość sceny / skala modelu, średnica jak Droga Mleczna). */
export function milkyWayNearness(cameraDistance: number): number {
  return Math.min(1, Math.max(0, Math.log(MILKY_WAY_FAR.distance / cameraDistance) / Math.log(MILKY_WAY_FAR.distance / MILKY_WAY_NEAR.distance)))
}

/** Liczba punktów galaktyki z bliskości kamery (0–1): od `far` z daleka do `max` z bliska. */
export function galaxyPointCount(nearness: number, far: number, max: number): number {
  // Interpolacja w skali log. odległości i liczby punktów: przy przybliżaniu kółkiem gęstość rośnie płynnie.
  return Math.round(far * (max / far) ** nearness)
}

export function milkyWayPointCount(cameraDistance: number): number {
  return galaxyPointCount(milkyWayNearness(cameraDistance), MILKY_WAY_FAR.points, MILKY_WAY_NEAR.points)
}

/** Wygląd punktów galaktyki z bliskości kamery: z daleka 2,4 px i krycie 0,1, z bliska drobniejsze gwiazdy (2 px, 0,16). */
export function galaxyPointLook(nearness: number): { size: number; opacity: number } {
  return { size: THREE.MathUtils.lerp(2.4, 2, nearness), opacity: THREE.MathUtils.lerp(0.1, 0.16, nearness) }
}

/**
 * Bufor punktów dopisywany porcjami w wolnych chwilach przeglądarki, wspólny dla wszystkich okien na stronie: zamknięte
 * okno (brak słuchaczy) wstrzymuje dopisywanie, następne zaczyna od miejsca, w którym skończyło poprzednie.
 */
type PointFill = { pos: Float32Array; col: Float32Array; filled: number; max: number; grow(to: number): void; listeners: Set<(from: number, to: number) => void>; scheduled: boolean }

function scheduleFill(fill: PointFill) {
  if (fill.scheduled || fill.filled >= fill.max || !fill.listeners.size) return
  fill.scheduled = true
  const work = (deadline: { timeRemaining(): number }) => {
    fill.scheduled = false
    if (!fill.listeners.size) return
    const from = fill.filled
    // Porcje po 4000 punktów (ok. 3 ms) do końca wolnego czasu; przy przekroczonym limicie jedna porcja.
    do fill.grow(Math.min(fill.max, fill.filled + 4000))
    while (fill.filled < fill.max && deadline.timeRemaining() > 3)
    for (const listener of fill.listeners) listener(from, fill.filled)
    scheduleFill(fill)
  }
  if (typeof requestIdleCallback === 'function') requestIdleCallback(work, { timeout: 500 })
  else setTimeout(() => {
    // Bez requestIdleCallback (Safari): 8 ms pracy co 16 ms, licząc od początku porcji.
    const end = performance.now() + 8
    work({ timeRemaining: () => end - performance.now() })
  }, 16)
}

/** Geometria na dopisywanym buforze (sfera ograniczająca całego modelu, nie częściowo wypełnionego bufora). */
function fillGeometry(fill: PointFill, radius: number, onGrow: (from: number, to: number) => void): { geometry: THREE.BufferGeometry; dispose(): void } {
  const geometry = new THREE.BufferGeometry()
  const position = new THREE.BufferAttribute(fill.pos, 3)
  const color = new THREE.BufferAttribute(fill.col, 3)
  geometry.setAttribute('position', position)
  geometry.setAttribute('color', color)
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius)
  geometry.setDrawRange(0, fill.filled)
  const listener = (from: number, to: number) => {
    for (const attribute of [position, color]) {
      attribute.addUpdateRange(from * 3, (to - from) * 3)
      attribute.needsUpdate = true
    }
    onGrow(from, to)
  }
  fill.listeners.add(listener)
  scheduleFill(fill)
  return { geometry, dispose: () => { fill.listeners.delete(listener) } }
}

/** Wspólny bufor pełnej Drogi Mlecznej. Pełne 600 tys. punktów to ok. 0,5 s pracy, więc powyżej MILKY_WAY_START_POINTS
 *  bufor jest dopisywany w wolnych chwilach. */
let milkyWayFill: PointFill | null = null

/**
 * Model Drogi Mlecznej na wspólnym, dopisywanym buforze. `filled()` to liczba gotowych punktów (górna granica dla
 * drawRange), `onGrow` dostaje zakres dopisanych punktów, `dispose` odłącza model od dopisywania.
 */
export function milkyWayProgressive(texture: THREE.Texture, onGrow: (from: number, to: number) => void): {
  points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  filled(): number
  dispose(): void
} {
  if (!milkyWayFill) {
    const pos = new Float32Array(MILKY_WAY_MAX_POINTS * 3)
    const col = new Float32Array(MILKY_WAY_MAX_POINTS * 3)
    const generate = milkyWayGenerator(pos, col)
    const fill: PointFill = { pos, col, filled: 0, max: MILKY_WAY_MAX_POINTS, grow: (to) => { generate(to); fill.filled = to }, listeners: new Set(), scheduled: false }
    milkyWayFill = fill
  }
  const fill = milkyWayFill
  if (fill.filled < MILKY_WAY_START_POINTS) fill.grow(MILKY_WAY_START_POINTS)
  // Dysk do 50 j. z rozrzutem.
  const { geometry, dispose } = fillGeometry(fill, 60, onGrow)
  return { points: new THREE.Points(geometry, galaxyMaterial(texture)), filled: () => fill.filled, dispose }
}

// Poglądowe podpisy na grzbietach spiral tego samego modelu co gwiazdy.
function armAngle(radius: number, arm: number) {
  return Math.log(radius / 4) / Math.tan(12 * Math.PI / 180) + arm * Math.PI / 2
}

export const GALACTIC_REGIONS = [
  { name: 'Centrum Galaktyki', anchor: new THREE.Vector3() },
  ...([['Ramię Perseusza', 34, 0], ['Ramię Strzelca–Kila', 21, 1],
    ['Ramię Tarczy–Centaura', 16, 2], ['Ramię Zewnętrzne', 44, 3]] as const).map(([name, radius, arm]) => {
    const angle = armAngle(radius, arm)
    return { name, anchor: toThree([radius * Math.cos(angle), radius * Math.sin(angle), 0]) }
  }),
  { name: 'Ramię Lokalne (Oriona)', anchor: toThree([-26.7, 5, 0]) },
]

/** Punkty Drogi Mlecznej w buforach pos/col: każde wywołanie dopisuje dalsze punkty tej samej sekwencji (do indeksu `to`). */
function milkyWayGenerator(pos: Float32Array, col: Float32Array): (to: number) => void {
  const rnd = (() => {
    let s = 7
    return () => ((s = (s * 16807) % 2147483647) / 2147483647)
  })()
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd())
  let i = 0
  return (to) => { for (; i < to; i++) {
    let x: number, y: number, z: number, c: [number, number, number]
    const population = rnd()
    if (population < 0.22) {
      // Zgrubienie centralne z poprzeczką.
      const r = Math.abs(gauss()) * 4.5
      const a = rnd() * Math.PI * 2
      x = Math.cos(a) * r * 1.6
      y = Math.sin(a) * r * 0.7
      const bar = 0.44
      ;[x, y] = [x * Math.cos(bar) - y * Math.sin(bar), x * Math.sin(bar) + y * Math.cos(bar)]
      z = gauss() * 1.6
      c = [1, 0.86, 0.62]
    } else if (population < 0.42) {
      // Słabszy dysk pomiędzy ramionami, bez pustych szczelin.
      // Rozkład ucięty na brzegu dysku. Docięcie promienia do 50 tworzyło sztuczny pierścień.
      let r: number
      do { r = -Math.log(rnd() * rnd()) * 10 } while (r > 50)
      const a = rnd() * Math.PI * 2
      x = Math.cos(a) * r
      y = Math.sin(a) * r
      z = gauss() * 0.65
      c = [0.45, 0.42, 0.39]
    } else {
      // Cztery ramiona spiralne (spirala logarytmiczna, nachylenie ok. 12°).
      const arm = Math.floor(rnd() * 4)
      const r = 4 + Math.pow(rnd(), 0.8) * 46
      const theta = armAngle(r, arm) + gauss() * 0.16
      x = Math.cos(theta) * r + gauss() * 1.4
      y = Math.sin(theta) * r + gauss() * 1.4
      z = gauss() * 0.5
      const t = rnd()
      c = t < 0.15 ? [1, 0.55, 0.65] : t < 0.6 ? [0.62, 0.75, 1] : [0.85, 0.88, 1]
    }
    // toThree([x, y, z]) bez tworzenia obiektów na każdy punkt: (x, z, −y).
    pos[i * 3] = x
    pos[i * 3 + 1] = z
    pos[i * 3 + 2] = -y
    col[i * 3] = c[0]
    col[i * 3 + 1] = c[1]
    col[i * 3 + 2] = c[2]
  } }
}

export function galaxyMaterial(texture: THREE.Texture): THREE.PointsMaterial {
  return new THREE.PointsMaterial({ size: 2, map: texture, vertexColors: true, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false })
}

/** Zagęszczenie z bliska jak w Drodze Mlecznej: tyle razy więcej punktów niż z daleka (16 tys. → 600 tys.). */
const DENSIFY = MILKY_WAY_NEAR.points / MILKY_WAY_FAR.points
/** Sfera ograniczająca punktów zagęszczenia w jednostkach modelu (dysk do 49 j., skupiska dalej); Obłoki Magellana liczą własną. */
const LOCAL_GROUP_RADIUS = 100

/**
 * Punkty modeli Grupy Lokalnej są deterministyczne (stałe ziarno): bufory liczone raz na stronę, a kolejne sceny
 * (ponowne otwarcie okna) tworzą z nich tylko geometrię. Bufor widoku z daleka nie jest potem zmieniany; punkty
 * zagęszczenia to dalszy ciąg tej samej sekwencji (`next`), liczony dopiero przy zbliżeniu kamery do galaktyki.
 */
type LocalGroupBuffers = { pos: Float32Array; col: Float32Array; next: PointWriter; bound: number; detail: PointFill | null }
const modelBuffers = new Map<string, LocalGroupBuffers>()

/** Model galaktyki Grupy Lokalnej: punkty z daleka i zagęszczenie z bliska (jak Droga Mleczna). */
export interface LocalGroupModel {
  points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  /** Gęstość i wielkość punktów z odległości kamery od środka modelu (j. sceny); zwraca bliskość 0–1. */
  density(cameraDistance: number): number
  /** Odłącza zagęszczenie od dopisywania i zwalnia jego geometrię. */
  dispose(): void
}

export function localGroupGalaxy(o: DSO, profile: GalaxyProfile, texture: THREE.Texture): THREE.Points {
  return localGroupModel(o, profile, texture).points
}

/** `onGrow`: dopisane punkty zagęszczenia mieszczą się w bieżącej gęstości (scena potrzebuje nowej klatki). */
export function localGroupModel(o: DSO, profile: GalaxyProfile, texture: THREE.Texture, onGrow: () => void = () => {}): LocalGroupModel {
  // M31 i M33: średnice NASA; karły: średnica z rozmiaru kątowego i odległości katalogowej.
  const diameterLy = o.id === 'M 31' ? 220_000 : o.id === 'M 33' ? 50_000 : o.distLy! * o.majArcmin * Math.PI / 10_800
  const spiral = profile.kind === 'spiral' || profile.kind === 'flocculent'
  // Minimum próbek zachowuje czytelność karłów przy zbliżeniu; M33 ma rozległy, rozproszony dysk.
  // SMC jest ok. 3,7 raza dłuższy wzdłuż linii widzenia niż na niebie: więcej punktów, żeby z boku nie był bladą smugą.
  const depthPoints = o.id === 'NGC 292' ? SMC_DEPTH_POINTS : 1
  const count = o.id === 'M 31' ? 36000 : o.id === 'M 33' ? 8800 : Math.round(depthPoints * Math.max(600, 18000 * (diameterLy / MILKY_WAY_DIAMETER_LY) ** 1.8))
  // Z bliska jak Droga Mleczna, ale nie więcej punktów niż jej pełny model (M31 i LMC).
  const max = Math.min(MILKY_WAY_MAX_POINTS, Math.round(count * DENSIFY))
  const key = `lg:${o.id}:${count}:${o.paDeg}:${JSON.stringify(profile)}`
  let buffers = modelBuffers.get(key)
  if (!buffers) modelBuffers.set(key, buffers = localGroupBuffers(o, profile, count))
  const cache = buffers
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(cache.pos, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(cache.col, 3))
  const material = galaxyMaterial(texture)
  const points = new THREE.Points(geometry, material)
  points.scale.setScalar(diameterLy / MILKY_WAY_DIAMETER_LY)
  // PA jest mierzone na niebie od północy ku wschodowi, nie względem osi sceny.
  const sight = toThree(galacticVector(o)).normalize()
  const north = toThree(galacticVector({ raDeg: o.raDeg, decDeg: o.decDeg + 0.01 }))
  north.addScaledVector(sight, -north.dot(sight)).normalize()
  const east = north.clone().cross(sight).normalize()
  const pa = (o.paDeg ?? 0) * Math.PI / 180
  const major = north.clone().multiplyScalar(Math.cos(pa)).addScaledVector(east, Math.sin(pa))
  const minor = sight.clone().cross(major).normalize()
  points.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(major, minor, sight))
  if (spiral) {
    // Orientacja dysków z badań, nie z elipsy całej galaktyki obejmującej zgrubienie.
    // M31: https://academic.oup.com/mnras/article/366/3/996/994137
    // M33: https://www.aanda.org/articles/aa/pdf/2025/08/aa55408-25.pdf
    const inclination = (profile.kind === 'flocculent' ? 54 : 77) * Math.PI / 180
    points.rotateX(inclination)
  }
  // Zagęszczenie: osobne punkty (dziecko modelu, ten sam materiał i położenie) na buforze liczonym przy pierwszym zbliżeniu.
  let detail: { points: THREE.Points; fill: PointFill; dispose(): void } | null = null
  let wanted = 0
  return {
    points,
    density(cameraDistance) {
      const near = milkyWayNearness(cameraDistance / points.scale.x)
      wanted = galaxyPointCount(near, count, max) - count
      if (wanted > 0 && !detail) {
        const fill = cache.detail ??= detailFill(cache, max - count)
        const attached = fillGeometry(fill, cache.bound, (from) => { if (from < wanted) onGrow() })
        const detailPoints = new THREE.Points(attached.geometry, material)
        points.add(detailPoints)
        detail = { points: detailPoints, fill, dispose: () => { attached.dispose(); attached.geometry.dispose() } }
      }
      detail?.points.geometry.setDrawRange(0, Math.min(Math.max(0, wanted), detail.fill.filled))
      material.size = galaxyPointLook(near).size
      return near
    },
    dispose() {
      detail?.dispose()
      detail?.points.removeFromParent()
      detail = null
    },
  }
}

/** Bufor zagęszczenia: dalsze punkty sekwencji modelu, dopisywane w wolnych chwilach. */
function detailFill(cache: LocalGroupBuffers, count: number): PointFill {
  const pos = new Float32Array(count * 3)
  const col = new Float32Array(count * 3)
  const fill: PointFill = {
    pos, col, filled: 0, max: count, listeners: new Set(), scheduled: false,
    grow: (to) => {
      for (let i = fill.filled; i < to; i++) cache.next(pos, col, i)
      fill.filled = to
    },
  }
  return fill
}

/** Zapis kolejnego punktu sekwencji modelu pod indeksem `i` buforów pos/col. */
type PointWriter = (pos: Float32Array, col: Float32Array, i: number) => void

/** Bufory pierwszych `count` punktów modelu i generator dalszych (te same punkty niezależnie od `count`). */
export function localGroupBuffers(o: DSO, profile: GalaxyProfile, count: number): LocalGroupBuffers {
  const pos = new Float32Array(count * 3)
  const col = new Float32Array(count * 3)
  const { next, bound } = localGroupGenerator(o, profile)
  for (let i = 0; i < count; i++) next(pos, col, i)
  return { pos, col, next, bound, detail: null }
}

/** Generator punktów modelu i promień sfery, w której mieszczą się wszystkie punkty sekwencji (j. modelu). */
type ModelGenerator = { next: PointWriter; bound: number }
type Random = { rnd: () => number; gauss: () => number; radius: (length: number) => number }

function localGroupGenerator(o: DSO, profile: GalaxyProfile): ModelGenerator {
  const spiral = profile.kind === 'spiral' || profile.kind === 'flocculent'
  let seed = [...o.id].reduce((n, c) => n * 31 + c.charCodeAt(0), 7) >>> 0
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd())
  const radius = (length: number) => {
    let r: number
    do { r = -Math.log(Math.max(1e-9, rnd() * rnd())) * length } while (r > 49)
    return r
  }
  if (o.id === 'ESO 56-115') return lmcGenerator(o, profile, { rnd, gauss, radius })
  if (o.id === 'NGC 292') return smcGenerator(o, profile, { rnd, gauss, radius })
  const flocculent = profile.kind === 'flocculent'
  // Rozproszona otoczka i odrębny układ skupisk dla każdej galaktyki nieregularnej.
  const knots = Array.from({ length: profile.knots ?? 0 }, () => {
    const r = 10 + rnd() * 26
    const a = rnd() * Math.PI * 2
    return [Math.cos(a) * r, Math.sin(a) * r * profile.axisRatio, 2 + rnd() * 4]
  })
  // M33: skupiska młodych gwiazd w losowych miejscach obu ramion; ich promienie mają ten sam rozkład co dysk.
  const armClumps = flocculent ? Array.from({ length: 48 }, (_, i) => ({ arm: i % 2, r: radius(11), da: gauss() * 0.35 })) : []
  return { bound: LOCAL_GROUP_RADIUS, next: (pos, col, i) => {
    let x: number, y: number, z: number
    let color: [number, number, number]
    const part = rnd()
    if (spiral) {
      if (part < profile.core) {
        // M31: klasyczne zgrubienie i wydłużona składowa poprzeczki. M33: tylko małe zgrubienie.
        // https://www.aanda.org/articles/aa/pdf/2018/10/aa32517-17.pdf
        const r = radius(2.5)
        const a = rnd() * Math.PI * 2
        const h = rnd() * 2 - 1
        x = r * Math.sqrt(1 - h * h) * Math.cos(a)
        y = r * Math.sqrt(1 - h * h) * Math.sin(a)
        z = r * h * 0.65
        if (profile.bar && rnd() < 0.35) {
          // PA poprzeczki 55,7° rzutujemy z powrotem do płaszczyzny dysku nachylonego o 77°.
          const barAngle = -Math.atan(Math.tan((55.7 - (o.paDeg ?? 35)) * Math.PI / 180) / Math.cos(77 * Math.PI / 180))
          x *= 1.6
          y *= 0.65
          ;[x, y] = [x * Math.cos(barAngle) - y * Math.sin(barAngle), x * Math.sin(barAngle) + y * Math.cos(barAngle)]
        }
        color = [1, 0.8, 0.58]
      } else {
        const disk = part < profile.core + (flocculent ? 0.45 : 0.48)
        // Pierścień M31: ok. 10 kpc od centrum (NASA/Spitzer), na tle dysku i ramion.
        // https://science.nasa.gov/asset/webb/infrared-universe-andromeda-galaxy/
        const ring = !flocculent && part > 0.96
        let arm = Math.floor(rnd() * 2)
        // Skala dysku 11 j. modelu; dla M33 to 1,7 kpc przy średnicy 50 tys. lś (Kam i in. 2015).
        let r = ring ? 14.8 + gauss() * 2.4 : radius(11)
        // M33: dwa słabe, niesymetryczne ramiona ze skupiskami zamiast jednolitych wstęg.
        // https://www.aanda.org/articles/aa/pdf/2024/05/aa48910-23.pdf
        const clump = flocculent && !disk && rnd() < 0.6 ? armClumps[Math.floor(rnd() * armClumps.length)] : null
        if (clump) {
          arm = clump.arm
          r = Math.max(1, clump.r + gauss() * 1.2)
        }
        const pitch = (flocculent ? 22 + arm * 6 : 12) * Math.PI / 180
        const spiralAngle = Math.log(1 + r / 3) / Math.tan(pitch) + arm * Math.PI
        const scatter = () => (clump ? clump.da + gauss() * 0.12 : gauss() * (flocculent ? 0.5 : 0.35))
        const a = disk || ring ? rnd() * Math.PI * 2 : spiralAngle + scatter() + (flocculent ? 0.45 * Math.sin(r * 0.35 + arm * 2) : 0)
        if (ring) r += 1.5 * Math.sin(a) + 0.8 * Math.sin(3 * a)
        x = Math.cos(a) * r
        y = Math.sin(a) * r
        z = gauss() * (0.35 + r * 0.012)
        const hii = !disk && rnd() < (flocculent ? 0.09 : 0.035)
        color = disk ? (flocculent ? [0.56, 0.58, 0.64] : [0.42, 0.4, 0.37]) : hii ? [0.95, 0.42, 0.55] : ring ? [0.4, 0.45, 0.55] : [0.63, 0.76, 1]
        if (!flocculent) {
          // Poglądowe pasma pyłu: osłabienie światła w dysku, bez jasnego obrysu pierścienia.
          const lane = Math.exp(-((Math.sin(a - Math.log(1 + r / 3) / Math.tan(pitch) - 0.18) / 0.13) ** 2))
          const dim = 1 - 0.7 * lane * THREE.MathUtils.smoothstep(r, 4, 9)
          color = [color[0] * dim, color[1] * dim, color[2] * dim]
        }
      }
    } else if (profile.kind === 'elliptical') {
      const r = radius(part < profile.core ? 2.5 : 11)
      const a = rnd() * Math.PI * 2
      const h = rnd() * 2 - 1
      x = r * Math.sqrt(1 - h * h) * Math.cos(a)
      y = r * Math.sqrt(1 - h * h) * Math.sin(a) * profile.axisRatio
      z = r * h * profile.axisRatio
      color = part < profile.core ? [1, 0.83, 0.65] : [0.6, 0.53, 0.44]
    } else {
      if (part < 0.5) {
        const r = radius(12)
        const a = rnd() * Math.PI * 2
        x = Math.cos(a) * r
        y = Math.sin(a) * r * profile.axisRatio
        color = [0.44, 0.49, 0.56]
      } else if (profile.bar && part < 0.8) {
        x = (rnd() - 0.5) * (profile.barLength ?? 55)
        y = gauss() * 3 + (profile.barPa === undefined ? x * 0.12 : 0)
        if (profile.barPa !== undefined) {
          // Model leży w płaszczyźnie nieba: oś x w PA galaktyki, oś y w PA − 90°.
          const t = ((o.paDeg ?? 0) - profile.barPa) * Math.PI / 180
          ;[x, y] = [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)]
        }
        color = [0.65, 0.73, 0.86]
      } else {
        const [cx, cy, spread] = knots[Math.floor(rnd() * knots.length)]
        x = cx + gauss() * spread
        y = cy + gauss() * spread
        color = rnd() < 0.18 ? [0.94, 0.42, 0.55] : [0.6, 0.76, 1]
      }
      z = gauss() * 5
    }
    pos.set([x, y, z], i * 3)
    col.set(color, i * 3)
  } }
}

const LY_PER_KPC = 3261.56
const OLD_STARS: [number, number, number] = [0.44, 0.49, 0.56]
const BAR_STARS: [number, number, number] = [0.65, 0.73, 0.86]
const YOUNG_STARS: [number, number, number] = [0.6, 0.76, 1]
const HII_REGIONS: [number, number, number] = [0.94, 0.42, 0.55]

/** Kierunek na niebie (PA od N przez E) we współrzędnych modelu: oś x w PA z katalogu, oś y w PA − 90°, oś z od Słońca. */
function skyDir(o: DSO, pa: number): [number, number] {
  const d = (pa - (o.paDeg ?? 0)) * Math.PI / 180
  return [Math.cos(d), -Math.sin(d)]
}

/** Skala modelu Obłoku: średnica z rozmiaru kątowego i odległości katalogowej to 100 j. */
function magellanicScale(o: DSO) {
  const diameterKpc = o.distLy! * o.majArcmin * Math.PI / 10_800 / LY_PER_KPC
  return { unitsPerKpc: 100 / diameterKpc, unitsPerDeg: 6000 / o.majArcmin }
}

// LMC: dysk z Gaia DR4 (Gaia Collaboration, Jiménez-Arranz i in. 2026, https://doi.org/10.1051/0004-6361/202662982):
// i = 28,5°, Ω = 318°, czyli linia węzłów w PA 138° i strona bliższa w PA 48° (NE). Dysk, poprzeczka i ramię leżą
// w jednej płaszczyźnie; warp zewnętrznego dysku i zmiana nachylenia z promieniem są pominięte.
const LMC_INCLINATION = 28.5
const LMC_NEAR_PA = 318 - 270
// Środek dysku 0,76 kpc od środka poprzeczki (Rathore i in. 2025) w płaszczyźnie dysku, ku NE jak środek zewnętrznych
// izoplet (van der Marel 2001, https://doi.org/10.1086/323100). Poprzeczka leży przez to dalej niż środek dysku.
const LMC_DISK_OFFSET_KPC = 0.76
// Stosunek osi poprzeczki 0,54 z dopasowania izofot (Rathore i in. 2025).
const LMC_BAR_AXIS_RATIO = 0.54
// 30 Doradus (NGC 2070) z katalogu: PA 66°, 1,48° od środka LMC.
const LMC_30DOR = { pa: 66, deg: 1.48 }

function lmcGenerator(o: DSO, profile: GalaxyProfile, { rnd, gauss, radius }: Random): ModelGenerator {
  const { unitsPerKpc, unitsPerDeg } = magellanicScale(o)
  const inclination = LMC_INCLINATION * Math.PI / 180
  const near = skyDir(o, LMC_NEAR_PA)
  // Przesunięcie w płaszczyźnie prostopadle do linii węzłów skraca się na niebie o cos i.
  const offset = LMC_DISK_OFFSET_KPC * Math.cos(inclination) * unitsPerKpc
  const barPa = profile.barPa ?? 121
  const half = (profile.barLength ?? 46) / 2
  const along = skyDir(o, barPa)
  const across = skyDir(o, barPa - 90)
  const doradus = skyDir(o, LMC_30DOR.pa).map((v) => v * LMC_30DOR.deg * unitsPerDeg)
  // Jedno ramię północne od zachodniego końca poprzeczki (Gaia Collaboration, Luri i in. 2021,
  // https://doi.org/10.1051/0004-6361/202039588, rozdz. 7). Kształt krzywej poglądowy: od PA poprzeczki + 180°
  // przez północ ku wschodowi, promień od końca poprzeczki do ok. 3,5 kpc.
  const arm = (t: number) => {
    const d = skyDir(o, barPa + 180 + 150 * t)
    const r = half + 15 * t
    return [d[0] * r, d[1] * r]
  }
  const knotCount = profile.knots ?? 8
  const knots = Array.from({ length: knotCount }, (_, k) => [...arm((k + rnd()) / knotCount), 2 + rnd() * 3])
  const tanI = Math.tan(inclination)
  const skyMax = Math.max(49 + offset, half + 15 + 6.5 * 5)
  return {
    bound: Math.hypot(skyMax, skyMax * tanI + 6.5 * 5),
    next: (pos, col, i) => {
      let x: number, y: number
      let color: [number, number, number]
      const part = rnd()
      if (part < 0.5) {
        const r = radius(12)
        const a = rnd() * Math.PI * 2
        x = Math.cos(a) * r + near[0] * offset
        y = Math.sin(a) * r * profile.axisRatio + near[1] * offset
        color = OLD_STARS
      } else if (part < 0.8) {
        // Poprzeczka jako równomiernie wypełniona elipsa o półosiach `half` i 0,54 · `half`.
        const r = Math.sqrt(rnd())
        const a = rnd() * Math.PI * 2
        const u = Math.cos(a) * r * half
        const v = Math.sin(a) * r * half * LMC_BAR_AXIS_RATIO
        x = along[0] * u + across[0] * v
        y = along[1] * u + across[1] * v
        color = BAR_STARS
      } else if (part < 0.84) {
        x = doradus[0] + gauss() * 1.5
        y = doradus[1] + gauss() * 1.5
        color = rnd() < 0.5 ? HII_REGIONS : YOUNG_STARS
      } else {
        const [cx, cy, spread] = knots[Math.floor(rnd() * knots.length)]
        x = cx + gauss() * spread
        y = cy + gauss() * spread
        color = rnd() < 0.18 ? HII_REGIONS : YOUNG_STARS
      }
      // Wspólna płaszczyzna: strona NE bliżej Słońca (mniejsze z), grubość jak w pozostałych nieregularnych.
      const z = -(x * near[0] + y * near[1]) * tanI + gauss() * 5
      pos.set([x, y, z], i * 3)
      col.set(color, i * 3)
    },
  }
}

// SMC: stara populacja (RR Lyrae) to elipsoida wydłużona prawie dokładnie wzdłuż linii widzenia, głębia 1σ
// 4,3 ± 1,0 kpc (Muraveva i in. 2018, https://doi.org/10.1093/mnras/stx2514).
const SMC_OLD_DEPTH_KPC = 4.3
// Młoda populacja (poprzeczka i skrzydło) w płaszczyźnie cefeid: i = 64,4°, linia węzłów w PA 155°, strona NE bliżej
// (Subramanian & Subramaniam 2015, https://doi.org/10.1051/0004-6361/201424248).
const SMC_YOUNG_INCLINATION = 64.4
const SMC_YOUNG_NEAR_PA = 155 - 90
// Rozrzut młodych wokół płaszczyzny: z nachyleniem i skrzydłem daje głębię ok. 3,7 kpc, w zakresie 2,4–4,4 kpc dla cefeid
// w różnym wieku (Murray i in. 2026, preprint https://arxiv.org/abs/2612.02160).
const SMC_YOUNG_SCATTER_KPC = 3
// Skrzydło: składowa SE, ku LMC (Oey i in. 2018, https://doi.org/10.3847/2041-8213/aae892). NGC 456/460/465
// i NGC 602 z katalogu leżą w PA 108–110°, 1,6–2,8° od środka.
const SMC_WING = { pa: 110, fromDeg: 1.3, toDeg: 2.8 }
// Mnożnik liczby punktów SMC (wygląd, nie pomiar): wydłużenie ok. 3,7 raza wzdłuż linii widzenia przy tej samej
// gęstości punktów w przestrzeni co dawny model; od strony Ziemi SMC jest przez to jaśniejszy.
const SMC_DEPTH_POINTS = 4

function smcGenerator(o: DSO, profile: GalaxyProfile, { rnd, gauss, radius }: Random): ModelGenerator {
  const { unitsPerKpc, unitsPerDeg } = magellanicScale(o)
  const near = skyDir(o, SMC_YOUNG_NEAR_PA)
  const tanI = Math.tan(SMC_YOUNG_INCLINATION * Math.PI / 180)
  const oldDepth = SMC_OLD_DEPTH_KPC * unitsPerKpc
  const youngScatter = SMC_YOUNG_SCATTER_KPC * unitsPerKpc
  // Rozkład głębi ucięty na 3σ: przy kilkuset tysiącach punktów ogony gaussa dawały pojedyncze gwiazdy daleko od SMC.
  const clipped = () => {
    let g: number
    do g = gauss()
    while (Math.abs(g) > 3)
    return g
  }
  const knots = Array.from({ length: profile.knots ?? 7 }, () => {
    const d = skyDir(o, SMC_WING.pa + (rnd() - 0.5) * 20)
    const r = (SMC_WING.fromDeg + rnd() * (SMC_WING.toDeg - SMC_WING.fromDeg)) * unitsPerDeg
    return [d[0] * r, d[1] * r, 2 + rnd() * 3]
  })
  const skyMax = Math.max(49, SMC_WING.toDeg * unitsPerDeg + 6.5 * 5)
  return {
    bound: Math.hypot(skyMax, Math.max(3 * oldDepth, skyMax * tanI + 3 * youngScatter)),
    next: (pos, col, i) => {
      let x: number, y: number, z: number
      let color: [number, number, number]
      const part = rnd()
      if (part < 0.5) {
        const r = radius(12)
        const a = rnd() * Math.PI * 2
        x = Math.cos(a) * r
        y = Math.sin(a) * r * profile.axisRatio
        z = clipped() * oldDepth
        color = OLD_STARS
      } else {
        if (part < 0.8) {
          x = (rnd() - 0.5) * (profile.barLength ?? 55)
          y = gauss() * 3 + x * 0.12
          color = BAR_STARS
        } else {
          const [cx, cy, spread] = knots[Math.floor(rnd() * knots.length)]
          x = cx + gauss() * spread
          y = cy + gauss() * spread
          color = rnd() < 0.18 ? HII_REGIONS : YOUNG_STARS
        }
        z = -(x * near[0] + y * near[1]) * tanI + clipped() * youngScatter
      }
      pos.set([x, y, z], i * 3)
      col.set(color, i * 3)
    },
  }
}

export function galaxyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const ctx = canvas.getContext('2d')!
  const glow = ctx.createRadialGradient(16, 16, 0, 16, 16, 16)
  glow.addColorStop(0, 'rgba(255,255,255,1)')
  glow.addColorStop(0.2, 'rgba(255,255,255,0.65)')
  glow.addColorStop(0.55, 'rgba(255,255,255,0.12)')
  glow.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 32, 32)
  return new THREE.CanvasTexture(canvas)
}

export function dotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const ctx = c.getContext('2d')!
  // Miękka krawędź: przy kilku pikselach ostre koło zamienia się w plusik.
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16)
  g.addColorStop(0, '#fff')
  g.addColorStop(0.6, '#fff')
  g.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 32, 32)
  return new THREE.CanvasTexture(c)
}

export function textSprite(text: string, color = '#e6edf7', scale = 1): THREE.Sprite {
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')!
  const font = '600 44px ui-monospace, Consolas, monospace'
  ctx.font = font
  const w = Math.ceil(ctx.measureText(text).width) + 20
  c.width = w
  c.height = 64
  ctx.font = font
  ctx.fillStyle = color
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 10, 34)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }))
  s.scale.set((w / 64) * 2.2 * scale, 2.2 * scale, 1)
  return s
}

export function fixedSizeTextSprite(sprite: THREE.Sprite, sprites: THREE.Sprite[]) {
  sprite.userData.fixedPixelHeight = 14
  sprite.userData.aspectRatio = sprite.scale.x / sprite.scale.y
  sprites.push(sprite)
}

export function addStarNameLabels(group: THREE.Group, stars: ConstellationStar[], overlay: HTMLElement): StarNameLayout {
  const points = new Float32Array(stars.length * 6)
  const geometry = new THREE.BufferGeometry()
  const connectors = new THREE.BufferAttribute(points, 3)
  connectors.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', connectors)
  const leaderLines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x858b93, transparent: true, opacity: 0.7, depthWrite: false }))
  leaderLines.frustumCulled = false
  leaderLines.renderOrder = 1
  leaderLines.userData.starNameConnector = true
  group.add(leaderLines)
  const root = document.createElement('div')
  root.style.visibility = 'hidden'
  const labels = stars.map((star) => {
    const el = document.createElement('span')
    el.className = 'obs-label'
    el.textContent = star.name
    root.appendChild(el)
    return { el, position: position(star, star.distLy) }
  })
  overlay.appendChild(root)
  const anchors = labels.map((label) => ({ ...label, width: label.el.offsetWidth, height: label.el.offsetHeight }))
  root.hidden = true
  root.style.visibility = ''
  return { group, root, anchors, connectors }
}
