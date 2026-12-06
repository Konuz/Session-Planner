import { describe, expect, it } from 'vitest'
import { DEG, unitVector, type Mat3, type Vec3 } from './astro'
import { healpixFaceXY, nestIndex, nestToFaceXY } from './healpix'
import { allskyUvRect, coverageEdgeZ, detailOrder, everyVisibleTile, isSkyLook, skyLookSurvey, tileMesh, tileView, visibleTileDistance, visibleTiles } from './hipsSky'
import { projectionScale, viewMatrix } from './projection'

const toRaDec = (v: ArrayLike<number>, i = 0): [number, number] => [((Math.atan2(v[i + 1], v[i]) / DEG) + 360) % 360, Math.asin(v[i + 2]) / DEG]

describe('kopuła NSNS', () => {
  it('siatka kafelka: u to kolumna (y ściany), v to wiersz (x ściany), jak w obrazie kafelka HiPS', () => {
    const order = 3
    const [face, ix0, iy0] = healpixFaceXY(order, 314.7, 44.3)
    const npix = nestIndex(order, face, ix0, iy0)
    const mesh = tileMesh(order, npix, 4)
    // Wierzchołek i = 1 (x = 1/4), j = 3 (y = 3/4).
    const v = 1 * 5 + 3
    const [ra, dec] = toRaDec(mesh.dirs, v * 3)
    const [f, ix, iy] = healpixFaceXY(order + 9, ra, dec)
    expect(f).toBe(face)
    const row = ix - ix0 * 512
    const column = iy - iy0 * 512
    expect(Math.abs(column - mesh.uv[v * 2] * 512)).toBeLessThanOrEqual(1)
    expect(Math.abs(row - mesh.uv[v * 2 + 1] * 512)).toBeLessThanOrEqual(1)
    expect(mesh.indices.length).toBe(4 * 4 * 6)
    expect(Math.max(...mesh.indices)).toBe(24)
  })

  it('kafelki w polu: najpierw kafelek środka, bez kafelków spoza pokrycia i spod horyzontu', () => {
    const centre = unitVector(83.8, 30)
    const viewAt = (azDeg: number, altDeg: number, radius: number) => tileView({
      eqToView: viewMatrix({ azDeg, altDeg, fovDeg: 2 * radius }), scale: Math.SQRT2 / (2 * Math.tan(radius * DEG / 2)),
      width: 2, height: 2, cx: 1, cy: 1,
    })
    const view = viewAt(83.8, 30, 2)
    const tiles = visibleTiles(5, view, centre, -16)
    const [face, ix, iy] = healpixFaceXY(5, 83.8, 30)
    expect(tiles[0]).toBe(nestIndex(5, face, ix, iy))
    expect(tiles.length).toBeGreaterThan(3)
    expect(tiles.length).toBeLessThan(20)
    const south = unitVector(83.8, -40)
    expect(visibleTiles(5, viewAt(83.8, -40, 2), south, -16)).toEqual([])
    const nadir: Vec3 = [-centre[0], -centre[1], -centre[2]]
    expect(visibleTiles(5, view, nadir, -16)).toEqual([])
    // Kafelki tuż za granicą pokrycia zostają (część z nich ma dane).
    const edge = unitVector(200, -17)
    expect(visibleTiles(5, viewAt(200, -17, 1), edge, -16).length).toBeGreaterThan(0)
  })

  it('cała kopuła z samego Allsky, przy powiększeniu coraz drobniejsze rzędy', () => {
    expect(detailOrder(990, 5)).toBeNull()
    expect(detailOrder(256, 5)).toBe(1)
    expect(detailOrder(32, 5)).toBe(4)
    expect(detailOrder(5, 5)).toBe(5)
    expect(detailOrder(13, 6)).toBe(5)
    expect(detailOrder(12, 6)).toBe(6)
  })

  it('koło widoku: środek z trzeciego wiersza macierzy, promień z przekątnej ekranu, najwyżej 140°', () => {
    const m: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
    const viewport = { eqToView: m, width: 1600, height: 900, cx: 800, cy: 450, scale: 208 }
    const full = tileView(viewport)
    expect(full.centre).toEqual([0, 0, 1])
    expect(full.radiusDeg).toBeCloseTo(131.23, 1)
    expect(full.arcsecPerPx).toBeCloseTo(991.7, 1)
    expect(tileView({ ...viewport, scale: 50 }).radiusDeg).toBe(140)
  })

  it('Allsky: kafelek w siatce 27 kolumn, cofnięty o pół teksela', () => {
    expect(allskyUvRect(0, 1728, 1856)).toEqual([0.5 / 1728, 0.5 / 1856, 63 / 1728, 63 / 1856])
    const [u0, v0] = allskyUvRect(28, 1728, 1856)
    expect([u0 * 1728, v0 * 1856]).toEqual([64.5, 64.5])
  })

  it('wygląd z zapisu', () => {
    expect(isSkyLook('nsns')).toBe(true)
    expect(isSkyLook('nsnsRgb')).toBe(true)
    expect(isSkyLook('nsnsOhs')).toBe(true)
    expect(isSkyLook('nsnsSho')).toBe(true)
    expect(skyLookSurvey('nsnsSho')).toBe(skyLookSurvey('nsnsOhs'))
    expect([skyLookSurvey('default'), skyLookSurvey('nsns'), skyLookSurvey('nsnsRgb')]).toEqual([null, 'nsns', 'nsnsRgb'])
    expect(isSkyLook('dss2')).toBe(false)
    expect(nestToFaceXY(3, 767)).toEqual([11, 7, 7])
    expect(isSkyLook('gaia')).toBe(true)
    expect(skyLookSurvey('gaia')).toBe('gaiaDr4Stars')
  })

  it('brzeg pokrycia: pas ±0,5° wokół granicy, a przegląd całego nieba bez wygaszania', () => {
    const [lo, hi] = coverageEdgeZ(-16)
    expect(lo).toBeCloseTo(Math.sin(-16.5 * DEG), 12)
    expect(hi).toBeCloseTo(Math.sin(-15.5 * DEG), 12)
    // Na −90° oba brzegi pasa dałyby ten sam sinus (smoothstep bez szerokości); cały pas musi leżeć pod biegunem.
    const [south0, south1] = coverageEdgeZ(-90)
    expect(south0).toBeLessThan(south1)
    expect(south1).toBeLessThan(-1)
  })
})

describe('układ galaktyczny kafelków', () => {
  const near = (v: ArrayLike<number>, i: number, ra: number, dec: number) => {
    const [x, y, z] = unitVector(ra, dec)
    return Math.acos(Math.min(1, v[i] * x + v[i + 1] * y + v[i + 2] * z)) / DEG
  }

  it('kafelek rzędu 8 przy l = 0°, b = 0° leży w centrum Galaktyki (J2000)', () => {
    const [face, ix, iy] = healpixFaceXY(8, 0, 0)
    const mesh = tileMesh(8, nestIndex(8, face, ix, iy), 2, undefined, 'galactic')
    expect(near(mesh.dirs, 4 * 3, 266.405, -28.936)).toBeLessThan(0.2)
  })

  it('kafelek przy b = 90° leży przy biegunie N Galaktyki (J2000)', () => {
    const [face, ix, iy] = healpixFaceXY(8, 0, 90)
    const mesh = tileMesh(8, nestIndex(8, face, ix, iy), 2, undefined, 'galactic')
    expect(near(mesh.dirs, 4 * 3, 192.859, 27.128)).toBeLessThan(0.2)
  })

  it('kafelki w polu przy centrum Galaktyki: kafelek l = 0°, b = 0° tylko w układzie galaktycznym', () => {
    const centre = unitVector(266.4, -28.9)
    const view = tileView({
      eqToView: viewMatrix({ azDeg: 266.4, altDeg: -28.9, fovDeg: 4 }), scale: Math.SQRT2 / (2 * Math.tan(2 * DEG / 2)),
      width: 2, height: 2, cx: 1, cy: 1,
    })
    const [face, ix, iy] = healpixFaceXY(5, 0, 0)
    const npix = nestIndex(5, face, ix, iy)
    expect(visibleTiles(5, view, centre, -90, 'galactic')).toContain(npix)
    expect(visibleTiles(5, view, centre, -90)).not.toContain(npix)
  })
})

describe('kafelki w polu na rzędach > 5 (zejście od rodziców)', () => {
  // M11, ekran 1200 × 800 px, pole `fovDeg` na szerokość.
  const m11 = (fovDeg: number) => {
    const eqToView = viewMatrix({ azDeg: 282.77, altDeg: -6.27, fovDeg })
    const viewport = { eqToView, width: 1200, height: 800, cx: 600, cy: 400, scale: projectionScale(fovDeg, 600) }
    return { viewport, view: tileView(viewport), zenith: unitVector(282.77, -6.27) }
  }
  // Środek kafelka (wierzchołek 4 siatki 2 × 2) w prostokącie ekranu, tak jak liczy go `tileView`.
  const centreOnScreen = (order: number, p: number, frame: 'equatorial' | 'galactic', vp: ReturnType<typeof m11>['viewport']) => {
    const d = tileMesh(order, p, 2, undefined, frame).dirs
    const [x, y, z] = [d[12], d[13], d[14]]
    const m = vp.eqToView
    const depth = 1 + m[6] * x + m[7] * y + m[8] * z
    if (depth <= 0) return false
    const px = (2 * vp.scale * (m[0] * x + m[1] * y + m[2] * z)) / depth
    const py = (2 * vp.scale * (m[3] * x + m[4] * y + m[5] * z)) / depth
    return px >= -vp.cx && px <= vp.width - vp.cx && py >= -(vp.height - vp.cy) && py <= vp.cy
  }

  it('rząd 8 liczy się szybko (bez siatki 786 tys. kafelków)', () => {
    const { view, zenith } = m11(2)
    const start = performance.now()
    const tiles = visibleTiles(8, view, zenith, -90, 'galactic')
    expect(performance.now() - start).toBeLessThan(100)
    expect(tiles.length).toBeGreaterThan(0)
  })

  it('każdy kafelek rzędu 7 i 8 ze środkiem na ekranie jest na liście, a lista jest krótka', () => {
    for (const frame of ['equatorial', 'galactic'] as const) {
      for (const fovDeg of [2, 0.6]) {
        const { viewport, view, zenith } = m11(fovDeg)
        const tiles7 = new Set(visibleTiles(7, view, zenith, -90, frame))
        expect(tiles7.size, `${frame} ${fovDeg}° rząd 7`).toBeLessThan(200)
        for (let p = 0; p < 12 * 4 ** 7; p++) {
          if (centreOnScreen(7, p, frame, viewport)) expect(tiles7.has(p), `${frame} ${fovDeg}° rząd 7: ${p}`).toBe(true)
        }
        const tiles8 = new Set(visibleTiles(8, view, zenith, -90, frame))
        expect(tiles8.size, `${frame} ${fovDeg}° rząd 8`).toBeLessThan(200)
        const [cx, cy, cz] = unitVector(282.77, -6.27)
        for (let q = 0; q < 12 * 4 ** 6; q++) {
          const d = tileMesh(6, q, 2, undefined, frame).dirs
          if (d[12] * cx + d[13] * cy + d[14] * cz < Math.cos(3 * DEG)) continue
          for (let p = q * 16; p < q * 16 + 16; p++) {
            if (centreOnScreen(8, p, frame, viewport)) expect(tiles8.has(p), `${frame} ${fovDeg}° rząd 8: ${p}`).toBe(true)
          }
        }
      }
    }
  }, 60_000)
})

describe('pojedyncze kafelki w polu bez wyliczania całego pola (warstwy zapasowe kopuły)', () => {
  // Widok 1600 × 1000 px na M11 (azymut i wysokość jak w testach wyżej), zenit w środku albo obok.
  const viewAt = (fovDeg: number, zenith: Vec3 = unitVector(282.77, -6.27)) => {
    const eqToView = viewMatrix({ azDeg: 282.77, altDeg: -6.27, fovDeg })
    return { view: tileView({ eqToView, width: 1600, height: 1000, cx: 800, cy: 500, scale: projectionScale(fovDeg, 500) }), zenith }
  }
  // Rząd 8 w polu 60° (ok. 3 s tutaj) sprawdza test warstw zapasowych w hipsSkyGL.test.ts.
  const cases = [
    { fovDeg: 60, orders: [1, 3, 5, 6, 7] },
    { fovDeg: 8, orders: [4, 5, 6, 7, 8] },
    { fovDeg: 0.6, orders: [6, 7, 8] },
  ]
  // Kandydaci: całe rzędy ≤ 5 (siatka), a głębiej dzieci rodziców z pola powiększonego o 30 % (także rodziców tuż za brzegiem,
  // których dziecko może samo przejść test) i co 97. kafelek nieba.
  const candidates = (order: number, fovDeg: number, zenith: Vec3, frame: 'equatorial' | 'galactic') => {
    const n = 12 * 4 ** order
    if (order <= 5) return Array.from({ length: n }, (_, p) => p)
    const out = new Set<number>()
    for (const parent of visibleTiles(order - 1, viewAt(fovDeg * 1.3).view, zenith, -91, frame)) for (let p = parent * 4; p < parent * 4 + 4; p++) out.add(p)
    for (let p = 0; p < n; p += 97) out.add(p)
    return [...out]
  }

  it('visibleTileDistance: ten sam zbiór i ta sama kolejność co visibleTiles', () => {
    for (const frame of ['equatorial', 'galactic'] as const) {
      for (const { fovDeg, orders } of cases) {
        // Drugi zenit chowa część pola pod horyzontem; −16° to granica pokrycia NSNS.
        for (const [zenith, minDec] of [[undefined, -91], [unitVector(282.77, 40), -16]] as const) {
          const { view, zenith: zen } = viewAt(fovDeg, zenith)
          for (const order of orders) {
            const label = `${frame} ${fovDeg}° rząd ${order} δ ≥ ${minDec}`
            const expected = visibleTiles(order, view, zen, minDec, frame)
            const found = candidates(order, fovDeg, zen, frame)
              .map((p) => ({ p, d: visibleTileDistance(order, p, view, zen, minDec, frame) }))
              .filter((x): x is { p: number; d: number } => x.d !== null)
              .sort((a, b) => a.d - b.d)
              .map((x) => x.p)
            expect(found, label).toEqual(expected)
          }
        }
      }
    }
  }, 120_000)

  it('everyVisibleTile: to samo co visibleTiles(…).every(has)', () => {
    for (const frame of ['equatorial', 'galactic'] as const) {
      for (const { fovDeg, orders } of cases) {
        const { view, zenith } = viewAt(fovDeg)
        for (const order of orders) {
          const tiles = visibleTiles(order, view, zenith, -91, frame)
          const label = `${frame} ${fovDeg}° rząd ${order}`
          const all = new Set(tiles)
          const allButLast = new Set(tiles.slice(0, -1))
          const half = new Set(tiles.filter((_, i) => i % 2 === 0))
          expect(everyVisibleTile(order, view, zenith, -91, frame, (p) => all.has(p)), label).toBe(true)
          expect(everyVisibleTile(order, view, zenith, -91, frame, (p) => allButLast.has(p)), label).toBe(tiles.length === 0)
          expect(everyVisibleTile(order, view, zenith, -91, frame, (p) => half.has(p)), label).toBe(tiles.length <= 1)
        }
      }
    }
  }, 60_000)

  it('rząd 8 w polu 60°: brak pierwszego kafelka kończy sprawdzanie bez wyliczania ok. 100 tys. kafelków', () => {
    const { view, zenith } = viewAt(60)
    everyVisibleTile(8, view, zenith, -91, 'galactic', () => false)
    const start = performance.now()
    for (let i = 0; i < 10; i++) expect(everyVisibleTile(8, view, zenith, -91, 'galactic', () => false)).toBe(false)
    expect(performance.now() - start).toBeLessThan(50)
  })
})
