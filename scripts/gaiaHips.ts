// Kafelki HiPS z mapy całego nieba w rzucie CAR (prostokątnym) we współrzędnych galaktycznych, czyli z obrazu ESA Gaia DR4.
// Kafelek ma 512 × 512 px: wiersz = ix, kolumna = iy piksela HEALPix NESTED rzędu k + 9 (jak `layoutTan` w `src/lib/hips.ts`).
// Najwyższy rząd próbkujemy dwuliniowo z obrazu, niższe uśredniamy 2 × 2 z dzieci; Allsky to kafelki rzędu 3 pomniejszone do 64 px.
import { EQ_TO_GAL } from '../src/lib/astro.ts'
import { faceXYToVec, nestToFaceXY } from '../src/lib/healpix.ts'

export const TILE_PX = 512
// Standard HiPS, jak `ALLSKY_*` w `src/lib/hipsSky.ts` (moduł z importami wartości, Node go nie wczyta).
export const ALLSKY_ORDER = 3
export const ALLSKY_CELL_PX = 64
export const ALLSKY_COLUMNS = 27

/** Obraz RGB, 3 bajty na piksel, wiersze od góry. */
export interface RgbImage { data: Uint8Array; width: number; height: number }

/**
 * Rozjaśnienie obrazu ESA przed rzutowaniem (wybór z 3.12.2026): poziomy czerń 3, biel 210, potem gamma 0,8.
 * Obraz jest ciemny (mediana pasa |b| < 10° to 79/255, zimowa Droga Mleczna 56–72); czerń 3 trzyma tło z dala od Galaktyki
 * ciemne, a biel 210 przycina kanał w 0,19 % pikseli nieba (1,7 % pasa |b| < 10°, głównie zgrubienie centralne).
 */
export const GAIA_LEVELS = { black: 3, white: 210, gamma: 0.8 }

/** Tablica 256 wartości: (v − czerń) / (biel − czerń) przycięte do 0..1, do potęgi gamma, × 255. */
export function levelsLut({ black, white, gamma }: typeof GAIA_LEVELS): Uint8Array {
  return Uint8Array.from({ length: 256 }, (_, v) => Math.round(255 * Math.min(1, Math.max(0, (v - black) / (white - black))) ** gamma))
}

/** Ta sama tablica dla każdego kanału, w miejscu. */
export function applyLut(img: RgbImage, lut: Uint8Array) {
  const { data } = img
  for (let i = 0; i < data.length; i++) data[i] = lut[data[i]]
}

const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = EQ_TO_GAL

/**
 * Ciągłe współrzędne obrazu CAR kierunku J2000 (x od 0 do W, y od 0 do H; środek piksela (i, j) to (i + 0,5, j + 0,5)).
 * Układ obrazu ESA: l = 0° w środku, l rośnie w lewo, b = +90° u góry. Sprawdzone 3.12.2026 na LMC, SMC i pięciu
 * gromadach kulistych: najjaśniejszy piksel do 1 px od przewidzianego.
 */
export function carXY(x: number, y: number, z: number, width: number, height: number): [number, number] {
  const l = Math.atan2(m3 * x + m4 * y + m5 * z, m0 * x + m1 * y + m2 * z)
  const b = Math.asin(Math.max(-1, Math.min(1, m6 * x + m7 * y + m8 * z)))
  return [width / 2 - (l * width) / (2 * Math.PI), (0.5 - b / Math.PI) * height]
}

/** Próbka dwuliniowa w punkcie (x, y) zapisana w `out[o..o+2]`; x zawija się wokół nieba, y kończy się na biegunach. */
function sampleInto(img: RgbImage, x: number, y: number, out: Uint8Array, o: number) {
  const { data, width: w, height: h } = img
  const fx = x - 0.5
  const fy = y - 0.5
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const tx = fx - x0
  const ty = fy - y0
  const xa = ((x0 % w) + w) % w
  const xb = (xa + 1) % w
  const ya = Math.max(0, Math.min(h - 1, y0))
  const yb = Math.max(0, Math.min(h - 1, y0 + 1))
  const p00 = (ya * w + xa) * 3, p10 = (ya * w + xb) * 3, p01 = (yb * w + xa) * 3, p11 = (yb * w + xb) * 3
  for (let c = 0; c < 3; c++) {
    const top = data[p00 + c] + (data[p10 + c] - data[p00 + c]) * tx
    const bottom = data[p01 + c] + (data[p11 + c] - data[p01 + c]) * tx
    out[o + c] = Math.round(top + (bottom - top) * ty)
  }
}

/** Kafelek rzędu `order` (RGB 512 × 512) próbkowany z obrazu CAR w środkach pikseli HEALPix rzędu `order` + 9. */
export function carTile(img: RgbImage, order: number, npix: number): Uint8Array {
  const out = new Uint8Array(TILE_PX * TILE_PX * 3)
  const [face, tx, ty] = nestToFaceXY(order, npix)
  const nside = 2 ** (order + 9)
  for (let r = 0; r < TILE_PX; r++) {
    const fx = (tx * TILE_PX + r + 0.5) / nside
    for (let c = 0; c < TILE_PX; c++) {
      const [x, y, z] = faceXYToVec(face, fx, (ty * TILE_PX + c + 0.5) / nside)
      const [u, v] = carXY(x, y, z, img.width, img.height)
      sampleInto(img, u, v, out, (r * TILE_PX + c) * 3)
    }
  }
  return out
}

/** Kafelek rodzica ze średnich 2 × 2 czterech dzieci; dziecko 4p + c zajmuje połowę wierszy c & 1 i kolumn (c >> 1) & 1. */
export function parentTile(children: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(TILE_PX * TILE_PX * 3)
  const half = TILE_PX / 2
  const row = TILE_PX * 3
  children.forEach((child, c) => {
    const r0 = (c & 1) * half
    const c0 = ((c >> 1) & 1) * half
    for (let r = 0; r < half; r++) {
      for (let k = 0; k < half; k++) {
        const o = ((r0 + r) * TILE_PX + c0 + k) * 3
        const i = (2 * r * TILE_PX + 2 * k) * 3
        for (let ch = 0; ch < 3; ch++) out[o + ch] = (child[i + ch] + child[i + 3 + ch] + child[i + row + ch] + child[i + row + 3 + ch] + 2) >> 2
      }
    }
  })
  return out
}

/** Pusty (czarny) obraz Allsky rzędu 3: 27 kolumn × 29 wierszy komórek po 64 px. */
export function allskyImage(): RgbImage {
  const width = ALLSKY_COLUMNS * ALLSKY_CELL_PX
  const height = Math.ceil((12 * 4 ** ALLSKY_ORDER) / ALLSKY_COLUMNS) * ALLSKY_CELL_PX
  return { data: new Uint8Array(width * height * 3), width, height }
}

/** Kafelek rzędu 3 pomniejszony do 64 px (średnia 8 × 8) w komórce (npix % 27, ⌊npix / 27⌋). */
export function putAllskyCell(allsky: RgbImage, npix: number, tile: Uint8Array) {
  const step = TILE_PX / ALLSKY_CELL_PX
  const x0 = (npix % ALLSKY_COLUMNS) * ALLSKY_CELL_PX
  const y0 = Math.floor(npix / ALLSKY_COLUMNS) * ALLSKY_CELL_PX
  for (let r = 0; r < ALLSKY_CELL_PX; r++) {
    for (let c = 0; c < ALLSKY_CELL_PX; c++) {
      const sum = [0, 0, 0]
      for (let dr = 0; dr < step; dr++) {
        for (let dc = 0; dc < step; dc++) {
          const i = ((r * step + dr) * TILE_PX + c * step + dc) * 3
          sum[0] += tile[i]
          sum[1] += tile[i + 1]
          sum[2] += tile[i + 2]
        }
      }
      const o = ((y0 + r) * allsky.width + x0 + c) * 3
      for (let ch = 0; ch < 3; ch++) allsky.data[o + ch] = Math.round(sum[ch] / (step * step))
    }
  }
}

/**
 * Wszystkie kafelki rzędów 0..`maxOrder` w kolejności drzewa (dzieci przed rodzicem). W pamięci najwyżej 4 kafelki
 * na rząd; `write` dostaje każdy kafelek i musi go zapisać przed powrotem.
 */
export async function buildTiles(img: RgbImage, maxOrder: number, write: (order: number, npix: number, rgb: Uint8Array) => Promise<void>): Promise<void> {
  const build = async (order: number, npix: number): Promise<Uint8Array> => {
    let rgb: Uint8Array
    if (order === maxOrder) rgb = carTile(img, order, npix)
    else {
      const children: Uint8Array[] = []
      for (let c = 0; c < 4; c++) children.push(await build(order + 1, npix * 4 + c))
      rgb = parentTile(children)
    }
    await write(order, npix, rgb)
    return rgb
  }
  for (let face = 0; face < 12; face++) await build(0, face)
}
