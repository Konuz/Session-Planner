// Granice gwiazdozbiorów IAU (Delporte 1930). Krawędzie są łukami stałej RA albo stałej Dec w epoce B1875,
// więc zagęszczamy je w B1875 i dopiero potem obracamy do J2000 (po precesji łuki stałej Dec nie leżą na
// równoleżnikach J2000). Bez importów wartości: moduł używa skrypt danych i testy.
import type { Mat3 } from './astro'

/** Chwila B1875.0 (1874-12-31 18:12:21,95 UT), ta sama co w `Constellation` z astronomy-engine. */
export const B1875_MS = Date.UTC(1874, 11, 31, 18, 12, 21, 950)

/** Krok zagęszczania [°]: łuk stałej RA po Dec, łuk stałej Dec po RA (odchyłka cięciwy ≤ 1″ przy każdej Dec). */
export const MERIDIAN_STEP_DEG = 1
export const PARALLEL_STEP_DEG = 0.5

export interface BoundaryEdge {
  /** M: łuk stałej RA (Dec rośnie), P: łuk stałej Dec (RA rośnie na wschód, także przez 0h). */
  kind: 'M' | 'P'
  /** Początek i koniec w B1875 [ra, dec] w stopniach. */
  from: [number, number]
  to: [number, number]
  /** Gwiazdozbiory po obu stronach (skróty IAU jak w sky.json). */
  cons: [string, string]
}

/** Granica w J2000 do rysowania: wektory jednostkowe kolejnych punktów [x, y, z, x, y, z, …]. */
export interface BoundaryLine {
  cons: [string, string]
  xyz: Float64Array
}

const sexagesimal = (text: string) => {
  const m = /^([+-]?)(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(text)
  if (!m) throw new Error(`Granice: zły zapis kąta „${text}”`)
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) + Number(m[3]) / 60 + Number(m[4]) / 3600)
}

const eastSpan = (fromRa: number, toRa: number) => (((toRa - fromRa) % 360) + 360) % 360

/**
 * Krawędzie z kultury nieba Stellarium `modern` (pole `edges`, lista P. Barbiera `edges_18.txt`):
 * `id1:id2 M+|P+ RA1 Dec1 RA2 Dec2 CON1 CON2`, RA w h:m:s, Dec w °:′:″, skróty wielkimi literami.
 * `abbrs` to skróty IAU aplikacji; dwie części Węża (SER1, SER2) dostają wspólny skrót Ser.
 */
export function parseBoundaryEdges(lines: string[], abbrs: Iterable<string>): BoundaryEdge[] {
  const byUpper = new Map([...abbrs].map((a) => [a.toUpperCase(), a]))
  const abbr = (code: string) => {
    const found = byUpper.get(code.replace(/^(SER)[12]$/, '$1'))
    if (!found) throw new Error(`Granice: nieznany gwiazdozbiór „${code}”`)
    return found
  }
  return lines.map((line) => {
    const cols = line.trim().split(/\s+/)
    if (cols.length !== 8 || !/^[MP]\+$/.test(cols[1])) throw new Error(`Granice: zły wiersz „${line}”`)
    const kind = cols[1][0] as 'M' | 'P'
    const from: [number, number] = [sexagesimal(cols[2]) * 15, sexagesimal(cols[3])]
    const to: [number, number] = [sexagesimal(cols[4]) * 15, sexagesimal(cols[5])]
    // Kontrola kształtu: łuk stałej RA rośnie w Dec, łuk stałej Dec obejmuje mniej niż pół okręgu na wschód.
    const ok = kind === 'M' ? from[0] === to[0] && to[1] > from[1] : from[1] === to[1] && eastSpan(from[0], to[0]) > 0 && eastSpan(from[0], to[0]) < 180
    if (!ok) throw new Error(`Granice: krawędź niezgodna z typem „${line}”`)
    return { kind, from, to, cons: [abbr(cols[6]), abbr(cols[7])] }
  })
}

/** Punkty krawędzi w B1875 [ra, dec] od początku do końca, z krokiem nie większym niż podany (RA w [0, 360)). */
export function densifyEdge(edge: BoundaryEdge, meridianStepDeg = MERIDIAN_STEP_DEG, parallelStepDeg = PARALLEL_STEP_DEG): [number, number][] {
  const [ra, dec] = edge.from
  if (edge.kind === 'M') {
    const span = edge.to[1] - dec
    const n = Math.ceil(span / meridianStepDeg)
    return Array.from({ length: n + 1 }, (_, i) => [ra, i === n ? edge.to[1] : dec + (span * i) / n])
  }
  const span = eastSpan(ra, edge.to[0])
  const n = Math.ceil(span / parallelStepDeg)
  return Array.from({ length: n + 1 }, (_, i) => [i === n ? edge.to[0] : (ra + (span * i) / n) % 360, dec])
}

/** Obrót kierunku [ra, dec] macierzą działającą na wektor kolumnowy; RA w [0, 360). */
export function rotateRaDec(m: Mat3, raDeg: number, decDeg: number): [number, number] {
  const ra = (raDeg * Math.PI) / 180, dec = (decDeg * Math.PI) / 180
  const x = Math.cos(dec) * Math.cos(ra), y = Math.cos(dec) * Math.sin(ra), z = Math.sin(dec)
  const X = m[0] * x + m[1] * y + m[2] * z, Y = m[3] * x + m[4] * y + m[5] * z, Z = m[6] * x + m[7] * y + m[8] * z
  return [(((Math.atan2(Y, X) * 180) / Math.PI) % 360 + 360) % 360, (Math.asin(Math.max(-1, Math.min(1, Z))) * 180) / Math.PI]
}

/** Format pliku `public/data/boundaries.json`: krawędzie w J2000, punkty [ra, dec, ra, dec, …] w stopniach. */
export interface BoundariesFile {
  v: 1
  source: string
  edges: { c: [string, string]; p: number[] }[]
}

let pending: Promise<BoundaryLine[]> | null = null

/** Granice dla kopuły; wczytywane dopiero po włączeniu warstwy. */
export function loadBoundaries(): Promise<BoundaryLine[]> {
  pending ??= fetch('/data/boundaries.json')
    .then((res) => {
      if (!res.ok) throw new Error(`Nie udało się wczytać granic gwiazdozbiorów (HTTP ${res.status})`)
      return res.json() as Promise<BoundariesFile>
    })
    .then((data) => data.edges.map(({ c, p }) => {
      const xyz = new Float64Array((p.length / 2) * 3)
      for (let i = 0; i < p.length / 2; i++) {
        const ra = (p[i * 2] * Math.PI) / 180, dec = (p[i * 2 + 1] * Math.PI) / 180
        xyz[i * 3] = Math.cos(dec) * Math.cos(ra)
        xyz[i * 3 + 1] = Math.cos(dec) * Math.sin(ra)
        xyz[i * 3 + 2] = Math.sin(dec)
      }
      return { cons: c, xyz }
    }))
    .catch((err) => {
      pending = null
      throw err
    })
  return pending
}
