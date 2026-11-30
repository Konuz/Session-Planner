import type { DSO, ObjectType } from './catalog'
import { catalogDistance, hasDistance, measurementDistance, SCOPE_LABELS, type DistanceScope } from './distance'
import { fmtDistance } from './format'

export type PhotoScale = 'galaxy' | 'universe'
export type PhotoCatalogKind = 'PGC' | 'QSO' | 'ACO'

export const PHOTO_CATALOG_LABELS: Record<PhotoCatalogKind, string> = {
  PGC: 'Galaktyki PGC', QSO: 'Kwazary', ACO: 'Gromady galaktyk ACO',
}

export interface PhotoCut {
  id: string
  type: ObjectType
  raDeg: number
  decDeg: number
  x: number
  y: number
  radius: number
  enabled: boolean
  distLy: number | null
  /** 1σ w lś; null: nieznana. */
  uncertaintyLy: number | null
  /** Czego dotyczy wartość (obiekt, populacja, gwiazda oświetlająca, obłok, przesunięcie ku czerwieni). */
  distanceScope: DistanceScope
  /** Metoda, krótko; '' bez odległości. */
  distanceMethod: string
  /** Publikacja lub katalog źródłowy; '' bez odległości. */
  distanceSource: string
  /** Bibcode ADS publikacji źródłowej; '' gdy brak. */
  distanceRef: string
  /** catalog, stars: ustalone przez aplikację (katalog, gwiazdy Gaia pola) i odświeżane z nowym katalogiem;
   *  regressor: oszacowanie modelu (niezweryfikowane), gdy łańcuch nic nie daje; user: wybór w edycji wycinka. */
  distanceOrigin: 'catalog' | 'stars' | 'regressor' | 'published' | 'user'
  catalogMatch?: { kind: PhotoCatalogKind; id: string; distance?: PhotoDistance }
}
/** Gwiazda Gaia DR3 w kadrze. Pozycja na epokę 2025,0 (jak katalog solvera), piksel z WCS zdjęcia. */
export interface PhotoStar {
  id: string
  x: number
  y: number
  raDeg: number
  decDeg: number
  gMag: number
  bpRp: number | null
  parallaxMas: number | null
  parallaxOverError: number | null
  /** Bailer-Jones et al. 2021, mediana odległości geometrycznej; null przy ϖ/σ < 5 lub braku rozwiązania. */
  distLy: number | null
  /** 16. i 84. percentyl rozkładu a posteriori. */
  distLoLy: number | null
  distHiLy: number | null
}
export interface PhotoStars { stars: PhotoStar[]; magLimit: number; fetchedAt: number }
export interface PhotoProject {
  version: 3
  id: string
  name: string
  image: string
  width: number
  height: number
  createdAt: number
  cuts: PhotoCut[]
  /** Zapisane zdjęcia sprzed rozszerzenia katalogów są uzupełniane po otwarciu. */
  catalogObjects?: { tablesVerified: true; warnings: string[] }
  astrometry: { raDeg: number; decDeg: number; rmsPx: number; matches: number; edgeMatches: number; edgeRmsPx: number | null; totalMs: number; wcs: unknown }
  /** null: gwiazd jeszcze nie pobrano (także po migracji z wersji 1). */
  stars: PhotoStars | null
}
export interface PhotoDistance extends Pick<PhotoCut, 'distLy' | 'uncertaintyLy' | 'distanceScope' | 'distanceMethod' | 'distanceSource' | 'distanceRef'> {
  source: 'Katalog' | 'SIMBAD' | 'NED'
  url: string
}
export interface PhotoDistances { measurements: PhotoDistance[]; warnings: string[] }
export interface PhotoCatalogResult { cuts: PhotoCut[]; warnings: string[]; complete: boolean }

/** Ponowienie pobrania uzupełnia listę, zachowując wybory i geometrię zapisanych wycinków. */
export function mergePhotoCatalogCuts(cuts: PhotoCut[], candidates: PhotoCut[]): PhotoCut[] {
  const byId = new Map(cuts.map((cut) => [cut.id, cut]))
  let changed = false
  for (const candidate of candidates) {
    const current = byId.get(candidate.id)
    if (!current) {
      byId.set(candidate.id, candidate)
      changed = true
    } else if (candidate.catalogMatch && (!current.catalogMatch || (!current.catalogMatch.distance && candidate.catalogMatch.distance))) {
      const recorded = candidate.catalogMatch.distance
      const distance = recorded && current.distLy === null && current.distanceOrigin !== 'user' ? measurementDistance(recorded, 'catalog') : undefined
      byId.set(current.id, { ...current, ...distance, catalogMatch: candidate.catalogMatch })
      changed = true
    }
  }
  return changed ? [...byId.values()] : cuts
}

type StoredCut = Omit<PhotoCut, 'distanceScope' | 'distanceMethod' | 'distanceRef' | 'distanceOrigin'> & { distanceScope: string }
/** Wycinek wersji 1–2: źródło było jednym tekstem, zakres „obiekt” albo „cały kompleks”. Wartość z katalogu aplikacji
 *  (Wikidata) i brak odległości odświeża potem nowy katalog; wybór z SIMBAD/NED zostaje. */
function migrateCut(cut: StoredCut): PhotoCut {
  const fromCatalog = !cut.distLy || cut.distanceSource === 'Wikidata — katalog aplikacji' || !cut.distanceSource
  return {
    ...cut, distanceScope: cut.distanceScope === 'complex' ? 'population' : 'object',
    distanceMethod: fromCatalog && cut.distLy ? 'Wikidata, niezweryfikowane' : '',
    distanceSource: fromCatalog && cut.distLy ? 'Wikidata (P2583)' : cut.distLy ? cut.distanceSource : '',
    distanceRef: '', distanceOrigin: fromCatalog ? 'catalog' : 'user',
  }
}

/** Zapis z IndexedDB → bieżąca wersja projektu; nieznane wersje odrzuca. */
export function migratePhotoProject(stored: unknown): PhotoProject | null {
  if (!stored || typeof stored !== 'object') return null
  const project = stored as Omit<PhotoProject, 'version' | 'stars' | 'cuts'> & { version: unknown; stars?: unknown; cuts: StoredCut[] }
  if (typeof project.id !== 'string' || !project.id || typeof project.width !== 'number' || !Number.isFinite(project.width) || project.width <= 0 || typeof project.height !== 'number' || !Number.isFinite(project.height) || project.height <= 0 || !project.astrometry || typeof project.astrometry !== 'object' || !Array.isArray(project.cuts)) return null
  const stars = project.version !== 1 && project.stars && Array.isArray((project.stars as PhotoStars).stars) ? project.stars as PhotoStars : null
  if (project.version === 1 || project.version === 2) return { ...project, version: 3, stars, cuts: project.cuts.map(migrateCut) }
  if (project.version === 3) {
    // Dawny znacznik ukończenia mógł oznaczać pustą odpowiedź uszkodzonego lustra.
    const catalogObjects = project.catalogObjects?.tablesVerified === true ? project.catalogObjects : undefined
    return { ...project, version: 3, stars, cuts: project.cuts as PhotoCut[], catalogObjects }
  }
  return null
}

/** Odległość jednym wierszem (podpowiedź): wartość ± σ, zakres (poza „obiekt”), metoda i źródło. */
export function distanceSummary(d: Pick<PhotoCut, 'distLy' | 'uncertaintyLy' | 'distanceScope' | 'distanceMethod' | 'distanceSource'>): string {
  if (!d.distLy) return 'bez ustalonej odległości'
  const value = `≈ ${fmtDistance(d.distLy)}${d.uncertaintyLy ? ` ± ${fmtDistance(d.uncertaintyLy)}` : ''}`
  return [value, d.distanceScope === 'object' ? '' : SCOPE_LABELS[d.distanceScope], d.distanceMethod, d.distanceSource].filter(Boolean).join(' · ')
}

/** Odległość obiektu katalogu opisana jak przy wycinku; bez opisu pomiaru (distInfo) sama wartość z niepewnością. */
export function catalogDistanceSummary(object: Pick<DSO, 'distLy' | 'distUncLy' | 'distInfo'>): string {
  const measured = catalogDistance(object)
  if (measured.distLy) return distanceSummary(measured)
  return object.distLy ? `≈ ${fmtDistance(object.distLy)}${object.distUncLy ? ` ± ${fmtDistance(object.distUncLy)}` : ''}` : distanceSummary(measured)
}

/** Wycinki pokazywane w 3D: włączone i z ustaloną odległością (σ ≤ 50 %). Pozostałych nie ma w scenie ani na liście. */
export function cutsInThreeD(cuts: PhotoCut[]): PhotoCut[] {
  return cuts.filter((cut) => cut.enabled && hasDistance(cut))
}

export function circleIntersectsImage(x: number, y: number, radius: number, width: number, height: number): boolean {
  return Math.hypot(x - Math.max(0, Math.min(width, x)), y - Math.max(0, Math.min(height, y))) <= radius
}

const ANCHOR_SLICES = 64

/** Punkt zaczepienia wycinka w kadrze zdjęcia: środek obiektu, a gdy leży poza kadrem — widoczna część jego okręgu
 *  (z płynnym przejściem przy brzegu, żeby obiekty ze środkiem tuż za krawędzią nie przeskakiwały w głąb kadru). */
export function photoCutAnchor(cut: { x: number; y: number; radius?: number }, width: number, height: number): { x: number; y: number } {
  if (!(width > 0 && height > 0)) return { x: cut.x, y: cut.y }
  if (cut.x >= 0 && cut.x <= width && cut.y >= 0 && cut.y <= height) return { x: cut.x, y: cut.y }
  const px = Math.max(0, Math.min(width, cut.x))
  const py = Math.max(0, Math.min(height, cut.y))
  const r = cut.radius ?? 0
  const dOut = Math.hypot(cut.x - px, cut.y - py)
  if (!(r > dOut)) return { x: px, y: py }
  const r2 = r * r
  const dyMax = Math.sqrt(Math.max(0, r2 - (cut.x - px) ** 2))
  const y0 = Math.max(0, cut.y - dyMax)
  const y1 = Math.min(height, cut.y + dyMax)
  if (!(y1 > y0)) return { x: px, y: py }
  let area = 0, mx = 0, my = 0
  const step = (y1 - y0) / ANCHOR_SLICES
  for (let i = 0; i < ANCHOR_SLICES; i++) {
    const y = y0 + (i + 0.5) * step
    const dx = Math.sqrt(Math.max(0, r2 - (y - cut.y) ** 2))
    const a = Math.max(0, cut.x - dx)
    const b = Math.min(width, cut.x + dx)
    if (b <= a) continue
    const len = b - a
    area += len
    mx += 0.5 * (a + b) * len
    my += y * len
  }
  if (!(area > 0)) return { x: px, y: py }
  const span = Math.min(r, Math.min(width, height) / 2)
  const t = span > 0 ? Math.min(1, dOut / span) : 1
  return { x: px + (mx / area - px) * t, y: py + (my / area - py) * t }
}

/** Kwadrat wycinka mieszczący się w zdjęciu i położony możliwie blisko środka obiektu. */
export function photoCropSquare(cut: Pick<PhotoCut, 'x' | 'y' | 'radius'>, width: number, height: number) {
  const side = Math.min(cut.radius * 2, width, height)
  return {
    x: Math.max(0, Math.min(cut.x - side / 2, width - side)),
    y: Math.max(0, Math.min(cut.y - side / 2, height - side)),
    side,
  }
}

export function photoAnchorKind(distLy: number | null, scale: PhotoScale): 'position' | 'direction' | 'outside' | 'local' {
  if (distLy === null || !Number.isFinite(distLy) || distLy <= 0) return 'direction'
  if (scale === 'galaxy' && distLy >= 150_000) return 'outside'
  if (scale === 'universe' && distLy < 150_000) return 'local'
  return 'position'
}

export function coveredPhotoCircles(circles: { x: number; y: number; radius: number }[]): boolean[] {
  return circles.map((circle, i) => circles.some((other, j) => j > i
    && (circle.x - other.x) ** 2 + (circle.y - other.y) ** 2 < (circle.radius + other.radius) ** 2))
}

/** Ciasne grupy dostają dwa krótkie szeregi podpisów, w kolejności celów na ekranie. */
export function photoCutLayout(targets: { x: number; y: number }[], width: number, height: number, origin?: { x: number; y: number }) {
  const placed = targets.map(p => ({ ...p, radius: 28 }))
  const pending = new Set(targets.map((_, i) => i))
  while (pending.size) {
    const first = pending.values().next().value!
    const group = [first]
    pending.delete(first)
    for (let head = 0; head < group.length; head++) {
      const p = targets[group[head]]
      for (const i of pending) {
        // Rosnąca grupa potrzebuje miejsca także po rozsunięciu obu kolumn.
        if (Math.abs(p.x - targets[i].x) < 120 && Math.abs(p.y - targets[i].y) < Math.ceil(group.length / 2) * 92) {
          group.push(i)
          pending.delete(i)
        }
      }
    }
    if (group.length === 1) continue
    group.sort((a, b) => targets[a].y - targets[b].y || targets[a].x - targets[b].x)
    const gap = Math.min(92, (height - 140) / Math.ceil(group.length / 2))
    const radius = Math.max(4, Math.min(28, (gap - 36) / 2))
    const left = Math.max(84, Math.min(...group.map(i => targets[i].x)) - 96)
    const right = Math.min(width - 84, Math.max(...group.map(i => targets[i].x)) + 96)
    for (const side of [0, 1]) {
      const column = group.filter((_, i) => i % 2 === side)
      if (!column.length) continue
      const ys: number[] = []
      column.forEach((i, row) => ys.push(Math.max(targets[i].y, row ? ys[row - 1] + gap : 0)))
      const shift = column.reduce((sum, i, row) => sum + targets[i].y - ys[row], 0) / column.length
      const boundedShift = Math.max(12 + radius - ys[0], Math.min(height - 128 - radius - ys.at(-1)!, shift))
      let x = side ? right : left
      if (origin && ys.some(y => Math.hypot(x - origin.x, y + boundedShift - origin.y) < radius + 40)) {
        x = side ? Math.min(width - 84, Math.max(x, origin.x + radius + 40)) : Math.max(84, Math.min(x, origin.x - radius - 40))
      }
      column.forEach((i, row) => { placed[i] = { x, y: ys[row] + boundedShift, radius } })
    }
  }
  return placed
}

export function photoPose(cut: Pick<PhotoCut, 'x' | 'y' | 'radius'>, frame: { x: number; y: number; scale: number }, destination: { x: number; y: number; radius: number }, progress: number) {
  const t = Math.max(0, Math.min(1, progress))
  const e = t * t * (3 - 2 * t)
  const source = { x: frame.x + cut.x * frame.scale, y: frame.y + cut.y * frame.scale, radius: cut.radius * frame.scale }
  return { x: source.x + (destination.x - source.x) * e, y: source.y + (destination.y - source.y) * e, radius: source.radius + (destination.radius - source.radius) * e }
}

/** Położenie płaskiego zdjęcia na scenie (marginesy: domyślnie jak stara nakładka, nad paskiem zdjęcia u dołu):
 *  lewy górny róg i skala piksela. */
export function photoFrame(width: number, height: number, image: { width: number; height: number }, inset = { top: 65, bottom: 105, side: 18 }): { x: number; y: number; scale: number } {
  const free = height - inset.top - inset.bottom
  const scale = Math.min((width - 2 * inset.side) / image.width, Math.max(80, free) / image.height)
  return { x: (width - image.width * scale) / 2, y: inset.top + (free - image.height * scale) / 2, scale }
}
