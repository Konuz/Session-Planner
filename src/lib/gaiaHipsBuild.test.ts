import { describe, expect, it } from 'vitest'
import { allskyImage, applyLut, buildTiles, carTile, carXY, GAIA_LEVELS, levelsLut, parentTile, putAllskyCell, TILE_PX, type RgbImage } from '../../scripts/gaiaHips.ts'
import { unitVector } from './astro'
import { healpixFaceXY, nestIndex } from './healpix'

// Próbkowanie kilkudziesięciu kafelków 512 × 512 trwa 1–3 s, a w pełnym przebiegu testów dłużej niż domyślne 5 s.
const HEAVY_MS = 30_000
const car = (raDeg: number, decDeg: number, width = 360, height = 180) => carXY(...unitVector(raDeg, decDeg), width, height)

describe('carXY: układ obrazu ESA (l = 0° w środku, l w lewo, b = +90° u góry)', () => {
  it('centrum Galaktyki w środku, biegun N na górze, LMC na prawo i poniżej środka', () => {
    const [cx, cy] = car(266.405, -28.936)
    expect(cx).toBeCloseTo(180, 1)
    expect(cy).toBeCloseTo(90, 1)
    expect(car(192.859, 27.128)[1]).toBeCloseTo(0, 1)
    const [lx, ly] = car(80.894, -69.756)
    expect(lx).toBeCloseTo(180 + 79.5, 0)
    expect(ly).toBeCloseTo(90 + 32.9, 0)
  })
})

/** Obraz W × H z funkcji barwy (x, y w środkach pikseli). */
function image(width: number, height: number, rgb: (x: number, y: number) => [number, number, number]): RgbImage {
  const data = new Uint8Array(width * height * 3)
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) data.set(rgb(i + 0.5, j + 0.5), (j * width + i) * 3)
  return { data, width, height }
}

describe('kafelki z obrazu CAR', () => {
  it('jasna plama trafia w kafelku w wiersz ix i kolumnę iy piksela HEALPix, jak czyta je hips.ts', () => {
    // ω Cen; obraz 0,5°/px, plama 1,5° wokół jego pikseli.
    const [ra, dec] = [201.697, -47.479]
    const [px, py] = car(ra, dec, 720, 360)
    const img = image(720, 360, (x, y) => (Math.abs(x - px) < 1.6 && Math.abs(y - py) < 1.6 ? [255, 255, 255] : [0, 0, 0]))
    const [face, ix, iy] = healpixFaceXY(9, ra, dec)
    const tile = carTile(img, 0, nestIndex(0, face, ix >> 9, iy >> 9))
    let sr = 0, sc = 0, n = 0
    for (let r = 0; r < TILE_PX; r++) for (let c = 0; c < TILE_PX; c++) {
      const v = tile[(r * TILE_PX + c) * 3]
      if (v > 128) { sr += r; sc += c; n++ }
    }
    expect(n).toBeGreaterThan(0)
    expect(Math.abs(sr / n - (ix & 511))).toBeLessThan(2)
    expect(Math.abs(sc / n - (iy & 511))).toBeLessThan(2)
  })

  it('rodzic z dzieci zgadza się z kafelkiem próbkowanym wprost (układ ćwiartek)', () => {
    // Gładki obraz bez szwu na l = 180°.
    const img = image(720, 360, (x, y) => [128 + 100 * Math.cos((2 * Math.PI * x) / 720), 128 + 100 * Math.sin((2 * Math.PI * x) / 720), (255 * y) / 360])
    for (const npix of [0, 5, 9]) {
      const direct = carTile(img, 0, npix)
      const fromChildren = parentTile([0, 1, 2, 3].map((c) => carTile(img, 1, npix * 4 + c)))
      let diff = 0
      for (let i = 0; i < direct.length; i++) diff += Math.abs(direct[i] - fromChildren[i])
      expect(diff / direct.length, `npix ${npix}`).toBeLessThan(1)
    }
  }, HEAVY_MS)

  it('buildTiles zapisuje dzieci przed rodzicem, wszystkie kafelki rzędów 0..max', async () => {
    const img = image(36, 18, () => [10, 20, 30])
    const written: string[] = []
    await buildTiles(img, 1, async (order, npix, rgb) => {
      expect(rgb[0]).toBe(10)
      written.push(`${order}/${npix}`)
    })
    expect(written).toHaveLength(12 + 48)
    expect(written.slice(0, 5)).toEqual(['1/0', '1/1', '1/2', '1/3', '0/0'])
  }, HEAVY_MS)
})

describe('rozjaśnienie GAIA_LEVELS', () => {
  it('czerń 3 → 0, od bieli 210 → 255, mediana pasa Drogi Mlecznej 79 → 114, bez spadków', () => {
    const lut = levelsLut(GAIA_LEVELS)
    expect([lut[0], lut[3], lut[210], lut[255]]).toEqual([0, 0, 255, 255])
    expect(lut[79]).toBe(114)
    for (let v = 1; v < 256; v++) expect(lut[v]).toBeGreaterThanOrEqual(lut[v - 1])
  })

  it('applyLut zmienia każdy kanał tą samą tablicą, w miejscu', () => {
    const img = image(2, 1, (x) => (x < 1 ? [79, 3, 255] : [10, 20, 30]))
    const lut = levelsLut(GAIA_LEVELS)
    applyLut(img, lut)
    expect(Array.from(img.data)).toEqual([114, 0, 255, lut[10], lut[20], lut[30]])
  })
})

describe('Allsky', () => {
  it('ma 27 × 29 komórek po 64 px, kafelek npix w komórce (npix % 27, ⌊npix / 27⌋)', () => {
    const allsky = allskyImage()
    expect([allsky.width, allsky.height]).toEqual([1728, 1856])
    const tile = new Uint8Array(TILE_PX * TILE_PX * 3).fill(200)
    putAllskyCell(allsky, 28, tile)
    const at = (x: number, y: number) => allsky.data[(y * allsky.width + x) * 3]
    expect(at(64 + 5, 64 + 5)).toBe(200)
    expect(at(64 + 63, 64 + 63)).toBe(200)
    expect(at(64 + 64, 64 + 5)).toBe(0)
    expect(at(5, 64 + 5)).toBe(0)
  })
})
