import { describe, expect, it } from 'vitest'
import { FULL_DOME } from './projection'
import { clampFov, MAX_FOV, pannedView, pinchedView, twoFingers } from './skyGesture'

const view = { azDeg: 90, altDeg: 30, fovDeg: 60 }

describe('gest dwoma palcami na kopule', () => {
  it('przesunięcie palców bez zmiany odległości przesuwa niebo jak przeciąganie', () => {
    const start = twoFingers({ x: 100, y: 100 }, { x: 200, y: 100 })
    const now = twoFingers({ x: 140, y: 80 }, { x: 240, y: 80 })
    expect(pinchedView(view, start, now, 300, 4)).toEqual(pannedView(view, 40, -20, 300))
  })

  it('rozsunięcie palców przybliża, zsunięcie oddala aż do całej kopuły', () => {
    const start = twoFingers({ x: 100, y: 100 }, { x: 200, y: 100 })
    expect(pinchedView(view, start, twoFingers({ x: 50, y: 100 }, { x: 250, y: 100 }), 300, 4).fovDeg).toBeCloseTo(30)
    expect(pinchedView(view, start, twoFingers({ x: 140, y: 100 }, { x: 160, y: 100 }), 300, 4)).toEqual(FULL_DOME)
  })

  it('na całej kopule przesunięcie dwoma palcami obraca niebo', () => {
    const start = twoFingers({ x: 100, y: 100 }, { x: 200, y: 100 })
    const now = twoFingers({ x: 160, y: 160 }, { x: 258, y: 160 })
    expect(pinchedView(FULL_DOME, start, now, 300, 4)).toEqual(pannedView(FULL_DOME, 59, 60, 300))
  })

  it('nie przybliża poniżej najmniejszego pola, chyba że widok już był węższy', () => {
    expect(clampFov(view, 1, 4).fovDeg).toBe(4)
    expect(clampFov({ ...view, fovDeg: 2 }, 1, 4).fovDeg).toBe(2)
    expect(clampFov(view, MAX_FOV + 10, 4)).toEqual(FULL_DOME)
  })
})
