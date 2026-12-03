import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { angularDistanceDeg, constellationOf, precessionMatrix, transpose } from './astro'
import { B1875_MS, densifyEdge, MERIDIAN_STEP_DEG, PARALLEL_STEP_DEG, parseBoundaryEdges, rotateRaDec, type BoundariesFile } from './constellationBoundaries'

const ABBRS = ['And', 'Lac', 'Cas', 'Cep', 'UMi', 'Oph', 'Ser', 'Tuc', 'Oct']
// Wiersze z pliku Stellarium: zwykły łuk, przejście przez 0h, łuk przy biegunie, Wąż w dwóch częściach, łuk stałej RA.
const FIXTURE = [
  '001:002 M+ 22:52:00 +34:30:00 22:52:00 +52:30:00 AND LAC',
  '006:007 P+ 23:35:00 +48:00:00 00:10:00 +48:00:00 AND CAS',
  '320:321 P+ 23:00:00 +88:00:00 08:00:00 +88:00:00 CEP UMI',
  '565:560 P+ 23:20:00 -75:00:00 00:00:00 -75:00:00 OCT TUC',
  '999:998 M+ 17:00:00 -12:00:00 17:00:00 -10:30:30 SER1 OPH',
]
const toJ2000 = transpose(precessionMatrix(B1875_MS))
const deg = (v: [number, number]) => ({ raDeg: v[0], decDeg: v[1] })

describe('parseBoundaryEdges', () => {
  it('czyta typ, kąty i skróty (SER1 → Ser)', () => {
    const edges = parseBoundaryEdges(FIXTURE, ABBRS)
    expect(edges[0]).toEqual({ kind: 'M', from: [343, 34.5], to: [343, 52.5], cons: ['And', 'Lac'] })
    expect(edges[3]).toEqual({ kind: 'P', from: [350, -75], to: [0, -75], cons: ['Oct', 'Tuc'] })
    expect(edges[4].to[1]).toBeCloseTo(-(10 + 30 / 60 + 30 / 3600), 10)
    expect(edges[4].cons).toEqual(['Ser', 'Oph'])
  })

  it('odrzuca nieznany gwiazdozbiór i krawędź niezgodną z typem', () => {
    expect(() => parseBoundaryEdges(['1:2 M+ 01:00:00 +10:00:00 01:00:00 +20:00:00 AND XYZ'], ABBRS)).toThrow(/XYZ/)
    expect(() => parseBoundaryEdges(['1:2 M+ 01:00:00 +10:00:00 02:00:00 +20:00:00 AND LAC'], ABBRS)).toThrow(/typem/)
    expect(() => parseBoundaryEdges(['1:2 P+ 01:00:00 +10:00:00 14:00:00 +10:00:00 AND LAC'], ABBRS)).toThrow(/typem/)
  })
})

describe('densifyEdge', () => {
  it('łuk jest ciągły, ma krok nie większy niż zadany i kończy się w wierzchołkach', () => {
    for (const edge of parseBoundaryEdges(FIXTURE, ABBRS)) {
      const pts = densifyEdge(edge)
      expect(pts[0]).toEqual(edge.from)
      expect(pts[pts.length - 1]).toEqual(edge.to)
      const step = edge.kind === 'M' ? MERIDIAN_STEP_DEG : PARALLEL_STEP_DEG * Math.cos((edge.from[1] * Math.PI) / 180)
      for (let i = 1; i < pts.length; i++) {
        expect(angularDistanceDeg(deg(pts[i - 1]), deg(pts[i]))).toBeLessThanOrEqual(step + 1e-9)
        // Punkty zostają na łuku stałej RA albo stałej Dec.
        if (edge.kind === 'M') expect(pts[i][0]).toBe(edge.from[0])
        else expect(pts[i][1]).toBe(edge.from[1])
      }
    }
  })

  it('łuk stałej Dec idzie na wschód przez 0h', () => {
    const [edge] = parseBoundaryEdges(['006:007 P+ 23:35:00 +48:00:00 00:10:00 +48:00:00 AND CAS'], ABBRS)
    const pts = densifyEdge(edge)
    // 35 min RA = 8,75° w krokach co ≤ 0,5°.
    expect(pts).toHaveLength(19)
    expect(pts.every(([ra]) => ra >= 353.75 || ra <= 2.5)).toBe(true)
  })
})

describe('rotateRaDec', () => {
  it('przesuwa wierzchołek And/Lac z B1875 do J2000 tak jak inne zestawienia granic', () => {
    // d3-celestial (granice J2000): 344,4653°, +35,1682°; różnica kilku sekund wynika z innej precesji.
    const [ra, dec] = rotateRaDec(toJ2000, 343, 34.5)
    expect(angularDistanceDeg({ raDeg: ra, decDeg: dec }, { raDeg: 344.4653, decDeg: 35.1682 })).toBeLessThan(0.005)
  })

  it('jest zgodny z przynależnością do gwiazdozbioru z astronomy-engine', () => {
    // Punkt w B1875 tuż na wschód od granicy And/Lac (22:52) należy do And, tuż na zachód do Lac.
    expect(constellationOf(deg(rotateRaDec(toJ2000, 343.02, 40)))).toBe('And')
    expect(constellationOf(deg(rotateRaDec(toJ2000, 342.98, 40)))).toBe('Lac')
  })
})

describe('public/data/boundaries.json', () => {
  const file = JSON.parse(readFileSync(new URL('../../public/data/boundaries.json', import.meta.url), 'utf8')) as BoundariesFile
  const vec = (p: number[], i: number) => {
    const ra = (p[i * 2] * Math.PI) / 180, dec = (p[i * 2 + 1] * Math.PI) / 180
    return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)]
  }
  const toRaDec = (v: number[]) => ({ raDeg: (Math.atan2(v[1], v[0]) * 180) / Math.PI, decDeg: (Math.asin(v[2]) * 180) / Math.PI })

  it('ma wszystkie 88 gwiazdozbiorów i 781 krawędzi', () => {
    expect(file.edges).toHaveLength(781)
    expect(new Set(file.edges.flatMap((e) => e.c)).size).toBe(88)
  })

  it('po obu stronach każdej krawędzi leżą jej dwa gwiazdozbiory', () => {
    const wrong: string[] = []
    for (const { c, p } of file.edges) {
      // Środek odcinka w połowie krawędzi (krawędź z dwoma punktami: środek całej krawędzi, z dala od narożników).
      const i = Math.floor((p.length / 2 - 1) / 2)
      const a = vec(p, i), b = vec(p, i + 1)
      const m = a.map((x, k) => (x + b[k]) / 2)
      // Normalna do krawędzi w płaszczyźnie stycznej: iloczyn wektorowy położenia i kierunku krawędzi.
      const t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const n = [m[1] * t[2] - m[2] * t[1], m[2] * t[0] - m[0] * t[2], m[0] * t[1] - m[1] * t[0]]
      const len = Math.hypot(...n)
      const eps = (0.01 * Math.PI) / 180
      const sides = [1, -1].map((s) => constellationOf(toRaDec(m.map((x, k) => x + (s * eps * n[k]) / len))))
      if ([...sides].sort().join() !== [...c].sort().join()) wrong.push(`${c.join('/')}: ${sides.join('/')}`)
    }
    expect(wrong).toEqual([])
  })

  it('granica każdego gwiazdozbioru jest zamknięta (każdy wierzchołek ma parzystą liczbę końców krawędzi)', () => {
    const ends = new Map<string, Map<string, number>>()
    for (const { c, p } of file.edges) {
      for (const con of c) {
        const counts = ends.get(con) ?? new Map<string, number>()
        for (const i of [0, p.length / 2 - 1]) {
          const key = `${p[i * 2]},${p[i * 2 + 1]}`
          counts.set(key, (counts.get(key) ?? 0) + 1)
        }
        ends.set(con, counts)
      }
    }
    const open = [...ends].flatMap(([con, counts]) => [...counts].filter(([, n]) => n % 2).map(([key]) => `${con} ${key}`))
    expect(open).toEqual([])
  })
})
