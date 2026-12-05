import { describe, expect, it } from 'vitest'
import { allskyImage, putAllskyCell, TILE_PX } from '../../scripts/hipsAllsky.ts'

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
