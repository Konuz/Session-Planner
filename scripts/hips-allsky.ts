// Allsky rzędu 3 dla zestawu z bufora pośrednika kafelków, którego źródło go nie podaje (mapa gwiazd Gaia DR4 z ESASky).
// Kafelki rzędu 3 bierze z dysku (po pełnej kopii `scripts/hips-mirror.ts`), brakujące pobiera ze źródła przez pośrednika.
// Użycie: node scripts/hips-allsky.ts <zestaw>. Uruchomiony serwer podaje nowy plik od razu (brak Allsky nie jest pamiętany).
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { createHipsStore, HIPS_SETS } from '../server/hipsProxy.ts'
import { ALLSKY_ORDER, allskyImage, putAllskyCell, TILE_PX } from './hipsAllsky.ts'

const set = process.argv[2]
if (!set || !Object.hasOwn(HIPS_SETS, set)) {
  console.error(`Użycie: node scripts/hips-allsky.ts <zestaw>. Dostępne: ${Object.keys(HIPS_SETS).join(', ')}`)
  process.exit(1)
}
const store = createHipsStore(process.env)
const allsky = allskyImage()
const count = 12 * 4 ** ALLSKY_ORDER
for (let npix = 0; npix < count; npix++) {
  const jpeg = await store.load({ set, order: ALLSKY_ORDER, npix })
  if (!jpeg) throw new Error(`${set}: brak kafelka Norder${ALLSKY_ORDER}/Npix${npix}`)
  const { data, info } = await sharp(jpeg).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  if (info.width !== TILE_PX || info.height !== TILE_PX || info.channels !== 3) throw new Error(`${set}: kafelek Npix${npix} ma ${info.width} × ${info.height} × ${info.channels}`)
  putAllskyCell(allsky, npix, data)
}
const out = await sharp(allsky.data, { raw: { width: allsky.width, height: allsky.height, channels: 3 } })
  .jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer()
const file = join(store.dir, set, `Norder${ALLSKY_ORDER}`, 'Allsky.jpg')
await mkdir(join(store.dir, set, `Norder${ALLSKY_ORDER}`), { recursive: true })
const temp = `${file}.${process.pid}.tmp`
await writeFile(temp, out)
await rename(temp, file).catch(async (error) => { await rm(temp, { force: true }); throw error })
console.log(`${set}: Allsky ${allsky.width} × ${allsky.height} (${(out.length / 1024).toFixed(0)} KB) → ${file}`)
