import { TOUCH } from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

/**
 * Dotyk: jeden palec nie obraca sceny i przewija stronę, dwa palce zbliżają i obracają.
 * Przy dwóch palcach przeglądarka nie przewija (preventDefault), więc gest trafia do OrbitControls.
 */
export function twoFingerTouch(controls: OrbitControls): { dispose(): void } {
  const el = controls.domElement as HTMLElement
  controls.touches = { ONE: null, TWO: TOUCH.DOLLY_ROTATE }
  el.style.touchAction = 'pan-x pan-y'
  const hold = (e: TouchEvent) => { if (e.touches.length > 1) e.preventDefault() }
  el.addEventListener('touchstart', hold, { passive: false })
  el.addEventListener('touchmove', hold, { passive: false })
  return {
    dispose() {
      el.removeEventListener('touchstart', hold)
      el.removeEventListener('touchmove', hold)
    },
  }
}
