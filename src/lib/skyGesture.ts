// Widok kopuły z przeciągania i z gestu dwoma palcami (przesunięcie + rozsunięcie palców), bez Reacta.
import { DEG } from './astro'
import { FULL_DOME, type View } from './projection'

/** Najszersze pole widoku: dalej widok przechodzi w całą kopułę. */
export const MAX_FOV = 184

/** Widok przesunięty o (dx, dy) pikseli ekranu, przy promieniu kopuły `radius` [px]. */
export function pannedView(base: View, dx: number, dy: number, radius: number): View {
  const degPerPx = base.fovDeg / (radius * 2)
  return {
    ...base,
    azDeg: (base.azDeg - dx * degPerPx / Math.max(0.2, Math.cos(base.altDeg * DEG)) + 360) % 360,
    altDeg: Math.max(-20, Math.min(90, base.altDeg + dy * degPerPx)),
  }
}

/** Pole widoku przycięte do zakresu; węższe niż `minFov` tylko wtedy, gdy widok już taki był. */
export function clampFov(base: View, fovDeg: number, minFov: number): View {
  const fov = Math.max(Math.min(minFov, base.fovDeg), Math.min(MAX_FOV, fovDeg))
  return fov >= MAX_FOV ? FULL_DOME : { ...base, fovDeg: fov }
}

export interface TwoFingers {
  /** Środek między palcami [px]. */
  mx: number
  my: number
  /** Odległość palców [px]. */
  dist: number
}

export function twoFingers(a: { x: number; y: number }, b: { x: number; y: number }): TwoFingers {
  return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
}

/** Widok z gestu dwoma palcami: środek przesuwa niebo, rozsunięcie palców przybliża. */
export function pinchedView(base: View, start: TwoFingers, now: TwoFingers, radius: number, minFov: number): View {
  const moved = pannedView(base, now.mx - start.mx, now.my - start.my, radius)
  const fovDeg = base.fovDeg * start.dist / now.dist
  // Z całej kopuły przesunięcie palców obraca niebo (jak przeciąganie myszą), zamiast wracać do widoku z zenitem.
  if (fovDeg >= MAX_FOV && base.fovDeg >= MAX_FOV) return moved
  return clampFov(moved, fovDeg, minFov)
}
