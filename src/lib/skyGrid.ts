// Siatka RA/Dec (J2000) na kopule: krok od skali widoku, linie tylko w widocznym obszarze.
import { DEG } from './astro'

export interface GridSteps {
  /** Krok linii głównych (z podpisami). */
  major: number
  /** Krok linii pośrednich; dzieli `major` bez reszty (równy mu, gdy pośrednich nie ma). */
  minor: number
}

/** Najmniejszy odstęp linii głównych i pośrednich na ekranie [px]. */
export const MAJOR_PX = 80
export const MINOR_PX = 20
/** Odstęp, poniżej którego pośrednie południki przy biegunie zlewają się i kończą. */
export const MERIDIAN_END_PX = 8

// Kroki Dec w sekundach łuku: 20°, 10°, 5°, 2°, 1°, 30′, 20′, 10′, 5′, 2′, 1′.
const DEC_LADDER = [72000, 36000, 18000, 7200, 3600, 1800, 1200, 600, 300, 120, 60]
// Kroki RA w sekundach czasu: 2h, 1h, 30m, 20m, 10m, 5m, 2m, 1m, 30s, 20s, 10s, 5s.
const RA_LADDER = [7200, 3600, 1800, 1200, 600, 300, 120, 60, 30, 20, 10, 5]

/** Główne: najmniejszy krok z odstępem ≥ MAJOR_PX (albo największy); pośrednie: najdrobniejszy dzielnik z odstępem ≥ MINOR_PX. */
function pickSteps(ladder: number[], pxPerUnit: number): GridSteps {
  const major = [...ladder].reverse().find((s) => s * pxPerUnit >= MAJOR_PX) ?? ladder[0]
  const minor = [...ladder].reverse().find((s) => major % s === 0 && s * pxPerUnit >= MINOR_PX) ?? major
  return { major, minor }
}

/** Kroki Dec [″] dla skali w środku widoku. */
export function decSteps(pxPerDeg: number): GridSteps {
  return pickSteps(DEC_LADDER, pxPerDeg / 3600)
}

/** Kroki RA [s czasu]; `pxPerDegRa` to px na stopień RA (już ze ściśnięciem cos Dec). */
export function raSteps(pxPerDegRa: number): GridSteps {
  return pickSteps(RA_LADDER, pxPerDegRa / 240)
}

const pad = (n: number) => String(n).padStart(2, '0')

export function gridRaLabel(raSec: number, stepSec: number): string {
  const t = ((Math.round(raSec) % 86400) + 86400) % 86400
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60
  if (stepSec >= 3600) return `${h}h`
  if (stepSec >= 60) return `${h}h${pad(m)}m`
  return `${h}h${pad(m)}m${pad(s)}s`
}

export function gridDecLabel(decArcsec: number, stepArcsec: number): string {
  const v = Math.round(decArcsec)
  const sign = v > 0 ? '+' : v < 0 ? '−' : ''
  const d = Math.floor(Math.abs(v) / 3600), m = Math.floor((Math.abs(v) % 3600) / 60)
  return stepArcsec >= 3600 ? `${sign}${d}°` : `${sign}${d}°${pad(m)}′`
}

export interface GridLine {
  kind: 'ra' | 'dec'
  major: boolean
  /** Podpis linii głównej; pusty dla pośredniej. */
  label: string
  /** Punkty linii jako wektory J2000, płasko: x, y, z kolejnych punktów (jedna tablica na linię, liczona co klatkę). */
  xyz: Float64Array
}

const MAX_POINTS = 720

/** Wartości k·step w przedziale [lo, hi]. */
function multiples(lo: number, hi: number, step: number): number[] {
  const out: number[] = []
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + 1e-9; k++) out.push(k * step)
  return out
}

/** Liczba odcinków od `from` do `to` co najwyżej co `stepDeg`. */
const segments = (from: number, to: number, stepDeg: number, minPoints: number) =>
  Math.min(MAX_POINTS, Math.max(minPoints, Math.ceil((to - from) / stepDeg)))

/** Krąg Dec `decDeg` od RA `from` do `to` (oba końce włącznie): sinus i cosinus Dec raz na linię. */
function decCircle(decDeg: number, from: number, to: number, stepDeg: number, minPoints: number): Float64Array {
  const n = segments(from, to, stepDeg, minPoints)
  const cd = Math.cos(decDeg * DEG), sd = Math.sin(decDeg * DEG)
  const out = new Float64Array((n + 1) * 3)
  for (let i = 0; i <= n; i++) {
    const r = (from + ((to - from) * i) / n) * DEG
    out[i * 3] = cd * Math.cos(r)
    out[i * 3 + 1] = cd * Math.sin(r)
    out[i * 3 + 2] = sd
  }
  return out
}

/** Południk `raDeg` od Dec `from` do `to` (oba końce włącznie): sinus i cosinus RA raz na linię. */
function meridian(raDeg: number, from: number, to: number, stepDeg: number): Float64Array {
  const n = segments(from, to, stepDeg, 1)
  const cr = Math.cos(raDeg * DEG), sr = Math.sin(raDeg * DEG)
  const out = new Float64Array((n + 1) * 3)
  for (let i = 0; i <= n; i++) {
    const d = (from + ((to - from) * i) / n) * DEG
    const cd = Math.cos(d)
    out[i * 3] = cd * cr
    out[i * 3 + 1] = cd * sr
    out[i * 3 + 2] = Math.sin(d)
  }
  return out
}

/**
 * Linie siatki RA/Dec dla widoku o środku (raDeg, decDeg): `cornerDeg` to odległość kątowa do narożnika ekranu,
 * `edgeDeg` do bliższej krawędzi, `pxPerDeg` skala w środku. Najpierw pośrednie, potem główne (kolejność rysowania).
 */
export function equatorialGrid(view: { raDeg: number; decDeg: number; cornerDeg: number; edgeDeg: number; pxPerDeg: number }): GridLine[] {
  const { raDeg, decDeg, cornerDeg, edgeDeg, pxPerDeg } = view
  const decLo = Math.max(-90, decDeg - cornerDeg)
  const decHi = Math.min(90, decDeg + cornerDeg)
  const poleInView = decHi >= 90 || decLo <= -90 || cornerDeg >= 90
  const ratio = Math.sin(Math.min(90, cornerDeg) * DEG) / Math.cos(decDeg * DEG)
  const fullRa = poleInView || ratio >= 1
  const halfRa = fullRa ? 180 : Math.asin(ratio) / DEG
  const raLo = fullRa ? 0 : raDeg - halfRa
  const raHi = fullRa ? 360 : raDeg + halfRa
  // Gęstość południków z odległości od bieguna w środku widoku; z biegunem w kadrze z odległości do krawędzi ekranu.
  const raScale = Math.max(Math.cos(decDeg * DEG), Math.sin(Math.min(90, edgeDeg) * DEG))
  const dec = decSteps(pxPerDeg)
  const ra = raSteps(pxPerDeg * raScale)
  const sampleDeg = Math.min(3, Math.max(cornerDeg / 40, 1e-3))
  const minor: GridLine[] = []
  const major: GridLine[] = []

  for (const v of multiples(decLo * 3600, decHi * 3600, dec.minor)) {
    if (Math.abs(v) >= 90 * 3600) continue
    const d = v / 3600
    const isMajor = v % dec.major === 0
    const cos = Math.max(Math.cos(d * DEG), 1e-6)
    const xyz = decCircle(d, raLo, raHi, sampleDeg / cos, fullRa ? 24 : 1)
    ;(isMajor ? major : minor).push({ kind: 'dec', major: isMajor, label: isMajor ? gridDecLabel(v, dec.major) : '', xyz })
  }

  const raValues = fullRa ? multiples(0, 86400 - ra.minor, ra.minor) : multiples(raLo * 240, raHi * 240, ra.minor)
  for (const v of raValues) {
    const t = ((v % 86400) + 86400) % 86400
    const isMajor = t % ra.major === 0
    let lo = decLo, hi = decHi
    if (!isMajor) {
      // Pośrednie południki do krawędzi kadru; kończą się dopiero przy biegunie, gdzie ich odstęp spada poniżej MERIDIAN_END_PX,
      // na najbliższej głównej linii Dec (w górę; gdyby to był biegun, w dół), żeby nie urywały się w pustym miejscu.
      const spacing = Math.acos(Math.min(1, MERIDIAN_END_PX / ((ra.minor / 240) * pxPerDeg))) / DEG
      const majorDeg = dec.major / 3600
      const up = Math.ceil(spacing / majorDeg - 1e-9) * majorDeg
      const limit = up < 90 ? up : Math.floor(spacing / majorDeg) * majorDeg
      lo = Math.max(lo, -limit)
      hi = Math.min(hi, limit)
      if (hi <= lo) continue
    }
    const xyz = meridian(t / 240, lo, hi, sampleDeg)
    ;(isMajor ? major : minor).push({ kind: 'ra', major: isMajor, label: isMajor ? gridRaLabel(t, ra.major) : '', xyz })
  }
  return [...minor, ...major]
}
