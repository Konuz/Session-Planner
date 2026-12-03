// Własny HiPS z barwnej mapy Drogi Mlecznej Gaia DR4 w buforze pośrednika kafelków (`HIPS_CACHE_DIR/gaia-dr4-v2`,
// domyślnie scripts/.cache/hips-proxy): obraz ESA 16000 × 8000 (rzut CAR we współrzędnych galaktycznych, 81″/px),
// rozjaśniony (`GAIA_LEVELS`: poziomy 3–210, gamma 0,8) → rzędy 0–3 (piksel rzędu 3: 51,5″) i Allsky. Obraz: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO; podziękowania: S. Moreira,
// A. Moitinho (Wydział Nauk Uniwersytetu Lizbońskiego), Gaia Archive Visualisation Service. Kafelki
// (obraz zmieniony: rozjaśnienie i rzut) są na tej samej licencji.
// Użycie: node scripts/gaia-dr4-hips.ts. Obraz źródłowy (193 MB) trafia raz do scripts/.cache/gaia-dr4; składanie
// potrzebuje ok. 1 GB pamięci. Przeglądarki trzymają kafelki w Cache Storage (`tracker-hips-v1`, `tracker-hips-allsky`),
// a odpowiedzi pośrednika 30 dni: inny wynik generowania wymaga nowej nazwy zestawu (np. gaia-dr4-v3)
// i nowego identyfikatora przeglądu w `src/lib/hips.ts` (klucz Cache Storage).
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { createHipsStore, HIPS_SETS, MIRROR_MARKER } from '../server/hipsProxy.ts'
import { ALLSKY_ORDER, allskyImage, applyLut, buildTiles, GAIA_LEVELS, levelsLut, putAllskyCell, TILE_PX } from './gaiaHips.ts'

const SET = 'gaia-dr4-v2'
const SOURCE = 'https://media.esa.int/global/public/common/image/2026/11/gaia-dr4-rgb-cartesian-16000x8000.png?dl'
const SOURCE_FILE = fileURLToPath(new URL('.cache/gaia-dr4/gaia-dr4-rgb-cartesian-16000x8000.png', import.meta.url))
const JPEG = { quality: 90, mozjpeg: true }

async function download(url: string, path: string) {
  if (existsSync(path)) return
  console.log(`Pobieranie ${url}`)
  const res = await fetch(url, { signal: AbortSignal.timeout(30 * 60_000) })
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`)
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.tmp`
  try {
    await pipeline(Readable.fromWeb(res.body as ReadableStream<Uint8Array>), createWriteStream(temp))
    const head = (await readFile(temp)).subarray(0, 4)
    if (head.toString('latin1') !== '\x89PNG') throw new Error(`${url}: brak obrazu PNG`)
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}

const start = Date.now()
const seconds = () => `${Math.round((Date.now() - start) / 1000)} s`
await download(SOURCE, SOURCE_FILE)
const { data, info } = await sharp(SOURCE_FILE, { limitInputPixels: false }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
if (info.channels !== 3) throw new Error(`Obraz źródłowy: ${info.channels} kanały zamiast 3`)
const img = { data: new Uint8Array(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height }
applyLut(img, levelsLut(GAIA_LEVELS))
console.log(`Obraz ${img.width} × ${img.height} wczytany i rozjaśniony · ${seconds()}`)

const { maxOrder } = HIPS_SETS[SET]
const dir = createHipsStore(process.env).dir
// Składanie obok gotowego zestawu: pośrednik podaje stary do chwili zamiany katalogów.
const part = join(dir, `${SET}.part`)
await rm(part, { recursive: true, force: true })
const allsky = allskyImage()
let tiles = 0
let bytes = 0
await buildTiles(img, maxOrder, async (order, npix, rgb) => {
  const jpeg = await sharp(rgb, { raw: { width: TILE_PX, height: TILE_PX, channels: 3 } }).jpeg(JPEG).toBuffer()
  const file = join(part, `Norder${order}`, `Dir${Math.floor(npix / 10000) * 10000}`, `Npix${npix}.jpg`)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, jpeg)
  tiles++
  bytes += jpeg.length
  if (order === ALLSKY_ORDER) putAllskyCell(allsky, npix, rgb)
  if (order === maxOrder && npix % 64 === 63) console.log(`  rząd ${order}: ${npix + 1}/${12 * 4 ** order} · ${seconds()}`)
})
const allskyJpeg = await sharp(allsky.data, { raw: { width: allsky.width, height: allsky.height, channels: 3 } }).jpeg(JPEG).toBuffer()
await writeFile(join(part, `Norder${ALLSKY_ORDER}`, 'Allsky.jpg'), allskyJpeg)
await writeFile(join(part, MIRROR_MARKER), JSON.stringify({
  source: SOURCE,
  credit: 'ESA/Gaia/DPAC',
  acknowledgements: 'Sandro Moreira, Andre Moitinho (Faculty of Sciences of the University of Lisbon), Gaia Archive Visualisation Service (GAVS)',
  licence: 'CC BY-SA 3.0 IGO',
  changes: `levels ${GAIA_LEVELS.black}–${GAIA_LEVELS.white}, gamma ${GAIA_LEVELS.gamma}; reprojected to HEALPix`,
  maxOrder,
  tiles,
  date: new Date().toISOString(),
}, null, 1))
await rm(join(dir, SET), { recursive: true, force: true })
await rename(part, join(dir, SET))
console.log(`${SET}: ${tiles} kafelków (${(bytes / 2 ** 20).toFixed(1)} MB) i Allsky (${(allskyJpeg.length / 2 ** 10).toFixed(0)} KB) w ${join(dir, SET)} · ${seconds()}`)
