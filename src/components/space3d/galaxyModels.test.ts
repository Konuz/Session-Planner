import * as THREE from 'three'
import { expect, it } from 'vitest'
import { galacticVector } from '../../lib/astro'
import type { DSO } from '../../lib/catalog'
import { LOCAL_GROUP_SHAPES, MILKY_WAY_MAX_POINTS, galaxyPointCount, localGroupBuffers, localGroupGalaxy, localGroupModel, milkyWayPointCount, milkyWayProgressive, toThree } from './galaxyModels'

const KPC_LY = 3261.56
// Pola z public/data/catalog.json, potrzebne do budowy modelu.
const M33 = { id: 'M 33', raDeg: 23.462, decDeg: 30.6602, majArcmin: 62.1, minArcmin: 36.7, paDeg: 23, distLy: 2781156 } as DSO
const LMC = { id: 'ESO 56-115', raDeg: 80.8938, decDeg: -69.7561, majArcmin: 646, minArcmin: 550, paDeg: 170, distLy: 161148 } as DSO

it('M33: jasność dysku maleje od środka ze skalą ok. 1,7 kpc', () => {
  const p = localGroupGalaxy(M33, LOCAL_GROUP_SHAPES['M 33'], new THREE.Texture()).geometry.getAttribute('position')
  // Model ma 100 j. średnicy; M33 ma 50 tys. lś.
  const kpcPerUnit = 500 / KPC_LY
  const density = (a: number, b: number) => {
    let n = 0
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getY(i)) * kpcPerUnit
      if (r >= a && r < b) n++
    }
    return n / (Math.PI * (b * b - a * a))
  }
  const rings = [density(0, 1), density(1, 2), density(2, 4), density(4, 6)]
  for (let i = 1; i < rings.length; i++) expect(rings[i]).toBeLessThan(rings[i - 1])
  // Dysk wykładniczy ze skalą 1,7 kpc (Kam i in. 2015): spadek ok. e^(3 / 1,7) ≈ 5,8 między 1,5 a 4,5 kpc.
  expect(density(1, 2) / density(4, 5)).toBeGreaterThan(4)
})

// Pole z public/data/catalog.json.
const SMC = { id: 'NGC 292', raDeg: 13.1866, decDeg: -72.8286, majArcmin: 299.9, minArcmin: 179.9, paDeg: 45, distLy: 197651 } as DSO

type SkyPoint = { e: number; n: number; d: number; color: number[] }
/** Punkty modelu na niebie: wschód i północ (j. modelu) oraz odległość wzdłuż linii widzenia (dodatnia dalej od Słońca). */
function skyPoints(o: DSO, count: number): SkyPoint[] {
  const profile = LOCAL_GROUP_SHAPES[o.id]
  const { quaternion } = localGroupGalaxy(o, profile, new THREE.Texture())
  const { pos, col } = localGroupBuffers(o, profile, count)
  const sight = toThree(galacticVector(o)).normalize()
  const north = toThree(galacticVector({ raDeg: o.raDeg, decDeg: o.decDeg + 0.01 }))
  north.addScaledVector(sight, -north.dot(sight)).normalize()
  const east = north.clone().cross(sight).normalize()
  const v = new THREE.Vector3()
  return Array.from({ length: count }, (_, i) => {
    v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyQuaternion(quaternion)
    return { e: v.dot(east), n: v.dot(north), d: v.dot(sight), color: [col[i * 3], col[i * 3 + 1], col[i * 3 + 2]] }
  })
}
// Populacje rozpoznawane po kolorze punktów modelu.
const colored = (points: SkyPoint[], ...colors: number[][]) =>
  points.filter((p) => colors.some((c) => c.every((v, k) => Math.abs(v - p.color[k]) < 1e-6)))
const OLD = [0.44, 0.49, 0.56], BAR = [0.65, 0.73, 0.86], YOUNG = [0.6, 0.76, 1], HII = [0.94, 0.42, 0.55]
const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / values.length
const std = (values: number[]) => { const m = mean(values); return Math.sqrt(mean(values.map((v) => (v - m) ** 2))) }
const kpcPerUnit = (o: DSO) => o.distLy! * o.majArcmin * Math.PI / 10_800 / KPC_LY / 100
const paOf = (e: number, n: number) => ((Math.atan2(e, n) * 180) / Math.PI + 360) % 360

/** Płaszczyzna d = a·e + b·n + c (najmniejsze kwadraty): nachylenie i PA strony dalszej. */
function plane(points: SkyPoint[]) {
  const me = mean(points.map((p) => p.e)), mn = mean(points.map((p) => p.n)), md = mean(points.map((p) => p.d))
  let ee = 0, nn = 0, en = 0, ed = 0, nd = 0
  for (const p of points) {
    const e = p.e - me, n = p.n - mn, d = p.d - md
    ee += e * e; nn += n * n; en += e * n; ed += e * d; nd += n * d
  }
  const det = ee * nn - en * en
  const a = (ed * nn - nd * en) / det, b = (nd * ee - ed * en) / det
  return { inclination: (Math.atan(Math.hypot(a, b)) * 180) / Math.PI, farPa: paOf(a, b) }
}

/** PA osi wielkiej na niebie i stosunek osi z momentów drugiego rzędu wokół środka. */
function moments(points: SkyPoint[]) {
  const me = mean(points.map((p) => p.e)), mn = mean(points.map((p) => p.n))
  let nn = 0, ee = 0, ne = 0
  for (const p of points) {
    const e = p.e - me, n = p.n - mn
    nn += n * n; ee += e * e; ne += n * e
  }
  const tr = nn + ee, det = nn * ee - ne * ne
  const l1 = tr / 2 + Math.sqrt(tr * tr / 4 - det), l2 = tr / 2 - Math.sqrt(tr * tr / 4 - det)
  return { pa: ((0.5 * Math.atan2(2 * ne, nn - ee) * 180) / Math.PI + 180) % 180, ratio: Math.sqrt(l2 / l1) }
}

it('LMC: poprzeczka w PA ok. 121° o stosunku osi 0,54 (Rathore i in. 2025)', () => {
  const bar = moments(colored(skyPoints(LMC, 20_000), BAR))
  expect(Math.abs(bar.pa - 121)).toBeLessThan(3)
  // Stosunek osi z momentów (dla równomiernie wypełnionej elipsy równy stosunkowi półosi), u Rathore z izofot.
  expect(bar.ratio).toBeCloseTo(0.54, 1)
})

it('LMC: dysk nachylony o 28,5°, bliżej strona NE (Gaia DR4)', () => {
  const lmc = plane(skyPoints(LMC, 20_000))
  expect(Math.abs(lmc.inclination - 28.5)).toBeLessThan(1.5)
  // Linia węzłów w PA 138°: strona dalsza w PA 228° (SW).
  expect(Math.abs(lmc.farPa - 228)).toBeLessThan(3)
})

it('LMC: środek dysku 0,76 kpc od poprzeczki ku NE, poprzeczka dalej', () => {
  const points = skyPoints(LMC, 20_000)
  const disk = colored(points, OLD)
  const e = mean(disk.map((p) => p.e)), n = mean(disk.map((p) => p.n))
  expect(Math.abs(paOf(e, n) - 48)).toBeLessThan(8)
  // Przesunięcie w płaszczyźnie dysku, na niebie skrócone o cos i.
  expect(Math.hypot(e, n) * kpcPerUnit(LMC)).toBeCloseTo(0.76 * Math.cos(28.5 * Math.PI / 180), 1)
  expect(mean(disk.map((p) => p.d))).toBeLessThan(mean(colored(points, BAR).map((p) => p.d)))
})

it('SMC: stara populacja wydłużona wzdłuż linii widzenia, głębia ok. 4,3 kpc (Muraveva i in. 2018)', () => {
  const points = skyPoints(SMC, 20_000)
  const depth = std(colored(points, OLD).map((p) => p.d)) * kpcPerUnit(SMC)
  expect(Math.abs(depth - 4.3)).toBeLessThan(0.3)
  // Cały model: głębia co najmniej 3 razy większa niż rozmiar na niebie wzdłuż osi wielkiej (RR Lyrae 3,3, cefeidy 4–5).
  const { pa } = moments(points)
  const along = points.map((p) => p.e * Math.sin(pa * Math.PI / 180) + p.n * Math.cos(pa * Math.PI / 180))
  expect(std(points.map((p) => p.d)) / std(along)).toBeGreaterThan(3)
})

it('SMC: młoda populacja w płaszczyźnie cefeid, NE bliżej (Subramanian & Subramaniam 2015)', () => {
  const young = colored(skyPoints(SMC, 20_000), BAR, YOUNG, HII)
  const smc = plane(young)
  expect(Math.abs(smc.inclination - 64.4)).toBeLessThan(3)
  // Linia węzłów w PA 155°: strona dalsza w PA 245° (SW).
  expect(Math.abs(smc.farPa - 245)).toBeLessThan(5)
  const depth = std(young.map((p) => p.d)) * kpcPerUnit(SMC)
  expect(depth).toBeGreaterThan(2.4)
  expect(depth).toBeLessThan(4.4)
})

it('SMC: skrzydło na SE, ku LMC (Oey i in. 2018)', () => {
  const wing = colored(skyPoints(SMC, 20_000), YOUNG, HII)
  const e = mean(wing.map((p) => p.e)), n = mean(wing.map((p) => p.n))
  expect(Math.abs(paOf(e, n) - 110)).toBeLessThan(10)
  // 1,3–2,8° od środka; model ma 100 j. na 299,9′.
  const deg = Math.hypot(e, n) * SMC.majArcmin / 6000
  expect(deg).toBeGreaterThan(1.3)
  expect(deg).toBeLessThan(2.8)
})

it.each([['LMC', LMC], ['SMC', SMC]] as const)('%s: wszystkie punkty sekwencji w sferze zagęszczenia', (_name, o) => {
  const { pos, bound } = localGroupBuffers(o, LOCAL_GROUP_SHAPES[o.id], 50_000)
  let max = 0
  for (let i = 0; i < pos.length; i += 3) max = Math.max(max, Math.hypot(pos[i], pos[i + 1], pos[i + 2]))
  expect(max).toBeLessThan(bound)
})

// Pola z public/data/catalog.json; spłaszczenie 1 − ε z McConnachie 2012 (WLM 0,35, NGC 3109 0,18).
const WLM = { id: 'PGC 143', raDeg: 0.492, decDeg: -15.461, majArcmin: 10.5, minArcmin: 3.6, paDeg: 5, distLy: 3120000 } as DSO
const N3109 = { id: 'NGC 3109', raDeg: 150.779, decDeg: -26.16, majArcmin: 16, minArcmin: 2.7, paDeg: 93, distLy: 4340000 } as DSO

it.each([['WLM', WLM, 5], ['NGC 3109', N3109, 93]] as const)('%s: model wydłużony na niebie wzdłuż PA z katalogu', (_name, o, paDeg) => {
  const model = localGroupGalaxy(o, LOCAL_GROUP_SHAPES[o.id], new THREE.Texture())
  const p = model.geometry.getAttribute('position')
  const sight = toThree(galacticVector(o)).normalize()
  const north = toThree(galacticVector({ raDeg: o.raDeg, decDeg: o.decDeg + 0.01 }))
  north.addScaledVector(sight, -north.dot(sight)).normalize()
  const east = north.clone().cross(sight).normalize()
  let nn = 0, ee = 0, ne = 0
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i)).applyQuaternion(model.quaternion)
    const n = v.dot(north), e = v.dot(east)
    nn += n * n
    ee += e * e
    ne += n * e
  }
  const pa = ((0.5 * Math.atan2(2 * ne, nn - ee) * 180) / Math.PI + 180) % 180
  const diff = Math.abs(pa - paDeg)
  expect(Math.min(diff, 180 - diff)).toBeLessThan(10)
  // Stosunek osi z momentów: wyraźnie wydłużone, nie okrągłe.
  const tr = nn + ee, det = nn * ee - ne * ne
  const l1 = tr / 2 + Math.sqrt(tr * tr / 4 - det), l2 = tr / 2 - Math.sqrt(tr * tr / 4 - det)
  expect(Math.sqrt(l2 / l1)).toBeLessThan(0.5)
})

it('Droga Mleczna: z daleka 16 tys. punktów, z bliska cały bufor, pomiędzy monotonicznie', () => {
  expect(milkyWayPointCount(2400)).toBe(16_000)
  expect(milkyWayPointCount(100)).toBe(MILKY_WAY_MAX_POINTS)
  const counts = [1200, 800, 400, 200, 150].map(milkyWayPointCount)
  for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThan(counts[i - 1])
})

it('Droga Mleczna: dopisywanie porcjami daje te same punkty co pierwsze 85 tys.', async () => {
  const model = milkyWayProgressive(new THREE.Texture(), () => {})
  const start = model.filled()
  expect(start).toBe(85_000)
  const before = (model.points.geometry.getAttribute('position').array as Float32Array).slice(0, start * 3)
  // Kilka porcji w tle (setTimeout poza przeglądarką).
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(model.filled()).toBeGreaterThan(start)
  // Porcje po ok. 8 ms co 16 ms: w 200 ms nie powstaje cały bufor naraz (dawny błąd: stały termin 8 ms liczył wszystko).
  expect(model.filled()).toBeLessThan(MILKY_WAY_MAX_POINTS)
  const after = model.points.geometry.getAttribute('position').array as Float32Array
  expect(before.findIndex((v, i) => v !== after[i])).toBe(-1)
  // Dopisane punkty leżą w dysku modelu (promień 50 j. z rozrzutem).
  let maxR = 0
  for (let i = start; i < model.filled(); i++) maxR = Math.max(maxR, Math.hypot(after[i * 3], after[i * 3 + 2]))
  expect(maxR).toBeLessThan(60)
  model.dispose()
})

it('galaxyPointCount: od liczby z daleka do liczby z bliska, w skali log.', () => {
  expect(galaxyPointCount(0, 600, 22_500)).toBe(600)
  expect(galaxyPointCount(1, 600, 22_500)).toBe(22_500)
  expect(galaxyPointCount(0.5, 100, 10_000)).toBe(1000)
})

it.each([['M33', M33], ['LMC', LMC], ['SMC', SMC]] as const)('%s: pierwsze punkty sekwencji nie zależą od długości bufora', (_name, o) => {
  const short = localGroupBuffers(o, LOCAL_GROUP_SHAPES[o.id], 500)
  const long = localGroupBuffers(o, LOCAL_GROUP_SHAPES[o.id], 2000)
  expect(Array.from(long.pos.slice(0, 1500))).toEqual(Array.from(short.pos))
  expect(Array.from(long.col.slice(0, 1500))).toEqual(Array.from(short.col))
  // Generator ciągnie dalej tę samą sekwencję.
  const pos = new Float32Array(3), col = new Float32Array(3)
  short.next(pos, col, 0)
  expect(Array.from(pos)).toEqual(Array.from(long.pos.slice(1500, 1503)))
})

it('Grupa Lokalna: zagęszczenie jak w Drodze Mlecznej dopiero przy zbliżeniu', async () => {
  const model = localGroupModel(M33, LOCAL_GROUP_SHAPES['M 33'], new THREE.Texture())
  const scale = model.points.scale.x
  // Z daleka (≥ 1200 j. modelu): tylko punkty widoku z daleka, bez zagęszczenia.
  expect(model.density(2000 * scale)).toBe(0)
  expect(model.points.children).toHaveLength(0)
  expect(model.points.material.size).toBeCloseTo(2.4)
  // Z bliska: dziecko z punktami zagęszczenia, rysowane w miarę dopisywania.
  expect(model.density(100 * scale)).toBe(1)
  expect(model.points.children).toHaveLength(1)
  expect(model.points.material.size).toBeCloseTo(2)
  await new Promise((resolve) => setTimeout(resolve, 100))
  model.density(100 * scale)
  const detail = model.points.children[0] as THREE.Points
  expect(detail.geometry.drawRange.count).toBeGreaterThan(0)
  // Z powrotem z daleka: zagęszczenie zostaje, ale nie jest rysowane.
  model.density(2000 * scale)
  expect(detail.geometry.drawRange.count).toBe(0)
  model.dispose()
  expect(model.points.children).toHaveLength(0)
})
