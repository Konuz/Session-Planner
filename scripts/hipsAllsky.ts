// Obraz Allsky rzędu 3 (standard HiPS) z kafelków 512 × 512 tego rzędu: 27 kolumn komórek po 64 px, kafelek npix w komórce
// (npix % 27, ⌊npix / 27⌋). Potrzebny dla zestawów, których źródło go nie ma (mapa gwiazd Gaia DR4): `scripts/hips-allsky.ts`.

export const TILE_PX = 512
// Standard HiPS, jak `ALLSKY_*` w `src/lib/hipsSky.ts` (moduł z importami wartości, Node go nie wczyta).
export const ALLSKY_ORDER = 3
export const ALLSKY_CELL_PX = 64
export const ALLSKY_COLUMNS = 27

/** Obraz RGB, 3 bajty na piksel, wiersze od góry. */
export interface RgbImage { data: Uint8Array; width: number; height: number }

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
