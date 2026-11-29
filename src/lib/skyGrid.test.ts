import { describe, expect, it } from 'vitest'
import { DEG } from './astro'
import { decSteps, equatorialGrid, gridDecLabel, gridRaLabel, raSteps } from './skyGrid'

// Skala kopuły ok. 900 px wysokości (promień 432 px): px/° w środku widoku dla danego pola widzenia.
const pxPerDeg = (fovDeg: number) => (432 / (2 * Math.tan((fovDeg / 4) * DEG))) * DEG
const angle = (a: number[], b: number[]) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / DEG
const decOf = (v: number[]) => Math.asin(v[2]) / DEG
const pointsOf = (l: { xyz: Float64Array }) => Array.from({ length: l.xyz.length / 3 }, (_, i) => [l.xyz[i * 3], l.xyz[i * 3 + 1], l.xyz[i * 3 + 2]])

describe('krok siatki Dec od skali widoku', () => {
  it('na całej kopule główne co 20°, pośrednie co 10°', () => {
    expect(decSteps(pxPerDeg(184))).toEqual({ major: 20 * 3600, minor: 10 * 3600 })
  })

  it('przy zbliżaniu gęstnieje: 10°/5°, 5°/1°, 1°/20′, 30′/10′, 5′/1′', () => {
    expect(decSteps(pxPerDeg(90))).toEqual({ major: 10 * 3600, minor: 5 * 3600 })
    expect(decSteps(pxPerDeg(40))).toEqual({ major: 5 * 3600, minor: 3600 })
    expect(decSteps(pxPerDeg(10))).toEqual({ major: 3600, minor: 20 * 60 })
    expect(decSteps(pxPerDeg(4))).toEqual({ major: 30 * 60, minor: 10 * 60 })
    expect(decSteps(pxPerDeg(0.5))).toEqual({ major: 5 * 60, minor: 60 })
  })

  it('pośrednie linie dzielą główne bez reszty', () => {
    for (const fov of [184, 120, 90, 60, 40, 20, 10, 4, 2, 1, 0.5]) {
      const { major, minor } = decSteps(pxPerDeg(fov))
      expect(major % minor).toBe(0)
    }
  })
})

describe('krok siatki RA (sekundy czasu)', () => {
  it('na całej kopule główne co 2h, pośrednie co 30m', () => {
    expect(raSteps(pxPerDeg(184))).toEqual({ major: 7200, minor: 1800 })
  })

  it('przy zbliżaniu gęstnieje do minut i sekund czasu', () => {
    expect(raSteps(pxPerDeg(4))).toEqual({ major: 120, minor: 30 })
    expect(raSteps(pxPerDeg(0.5))).toEqual({ major: 20, minor: 5 })
  })
})

describe('podpisy siatki', () => {
  it('RA w godzinach i minutach według kroku', () => {
    expect(gridRaLabel(21.5 * 3600, 1800)).toBe('21h30m')
    expect(gridRaLabel(21 * 3600, 7200)).toBe('21h')
    expect(gridRaLabel(5 * 3600 + 20, 10)).toBe('5h00m20s')
    expect(gridRaLabel(0, 3600)).toBe('0h')
  })

  it('Dec ze znakiem, minuty łuku tylko przy kroku poniżej stopnia', () => {
    expect(gridDecLabel(40 * 3600, 36000)).toBe('+40°')
    expect(gridDecLabel(-1.5 * 3600, 1800)).toBe('−1°30′')
    expect(gridDecLabel(0, 36000)).toBe('0°')
    expect(gridDecLabel(41 * 3600, 1800)).toBe('+41°00′')
  })
})

describe('linie siatki w widocznym obszarze', () => {
  it('w zbliżeniu (pole 4°, M31) tylko linie w kadrze, główne z podpisami', () => {
    const center = { raDeg: 10.68, decDeg: 41.27 }
    const cornerDeg = 3.5
    const lines = equatorialGrid({ ...center, cornerDeg, edgeDeg: 2, pxPerDeg: pxPerDeg(4) })
    const decs = lines.filter((l) => l.kind === 'dec')
    expect(decs.map((l) => l.label).filter(Boolean)).toEqual(['+38°00′', '+38°30′', '+39°00′', '+39°30′', '+40°00′', '+40°30′', '+41°00′', '+41°30′', '+42°00′', '+42°30′', '+43°00′', '+43°30′', '+44°00′', '+44°30′'])
    expect(lines.length).toBeLessThan(150)
    const c = [Math.cos(center.decDeg * DEG) * Math.cos(center.raDeg * DEG), Math.cos(center.decDeg * DEG) * Math.sin(center.raDeg * DEG), Math.sin(center.decDeg * DEG)]
    // Linie Dec przecinają kadr: punkt najbliższy środka leży w promieniu narożnika.
    for (const l of decs) expect(Math.min(...pointsOf(l).map((p) => angle(p, c)))).toBeLessThanOrEqual(cornerDeg + 1e-6)
    expect(lines.filter((l) => !l.major).every((l) => l.label === '')).toBe(true)
  })

  it('z biegunem w kadrze: pełne koło RA, pośrednie południki kończą się przed biegunem', () => {
    const lines = equatorialGrid({ raDeg: 0, decDeg: 89, cornerDeg: 3.5, edgeDeg: 2, pxPerDeg: pxPerDeg(4) })
    const ra = lines.filter((l) => l.kind === 'ra')
    const majors = ra.filter((l) => l.major)
    expect(majors).toHaveLength(24)
    expect(Math.max(...majors.flatMap((l) => pointsOf(l).map(decOf)))).toBeCloseTo(90, 5)
    const minorTop = Math.max(...ra.filter((l) => !l.major).flatMap((l) => pointsOf(l).map(decOf)))
    expect(minorTop).toBeLessThan(90)
    expect(minorTop).toBeGreaterThan(88)
  })

  it('pośrednie południki kończą się na głównej linii Dec, nie w pustym miejscu (telefon, pole 41°, Smok)', () => {
    const view = { raDeg: 266.03, decDeg: 48.87, cornerDeg: 36.2, edgeDeg: 22.66, pxPerDeg: 8.06 }
    const decHi = view.decDeg + view.cornerDeg
    const minorTops = equatorialGrid(view).filter((l) => l.kind === 'ra' && !l.major).map((l) => Math.max(...pointsOf(l).map(decOf)))
    expect(minorTops.length).toBeGreaterThan(0)
    for (const top of minorTops) {
      const onLine = Math.abs(top / 10 - Math.round(top / 10)) < 1e-6
      expect(onLine || Math.abs(top - decHi) < 1e-6).toBe(true)
    }
  })

  it('pośrednie południki sięgają krawędzi kadru, gdy kadr nie dochodzi do bieguna (telefon, pole ok. 40°, Cefeusz)', () => {
    const view = { raDeg: 337.5, decDeg: 45, cornerDeg: 28.6, edgeDeg: 19.2, pxPerDeg: 8.5 }
    const decHi = view.decDeg + view.cornerDeg
    const minorTops = equatorialGrid(view).filter((l) => l.kind === 'ra' && !l.major).map((l) => Math.max(...pointsOf(l).map(decOf)))
    expect(minorTops.length).toBeGreaterThan(0)
    for (const top of minorTops) expect(top).toBeCloseTo(decHi, 6)
  })

  it('na całej kopule Dec od −80° do +80° bez biegunów', () => {
    const lines = equatorialGrid({ raDeg: 100, decDeg: 52, cornerDeg: 131, edgeDeg: 94, pxPerDeg: pxPerDeg(184) })
    const majorDecs = lines.filter((l) => l.kind === 'dec' && l.major).map((l) => l.label)
    expect(majorDecs).toEqual(['−60°', '−40°', '−20°', '0°', '+20°', '+40°', '+60°', '+80°'])
    expect(lines.filter((l) => l.kind === 'dec' && !l.major)).toHaveLength(8)
  })
})
