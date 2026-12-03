// Tekstury i sprite'y three.js ze znaczników obiektów (rysunek na płótnie w `glyphCanvas.ts`).
import * as THREE from 'three'
import type { ObjectType } from '../../lib/catalog'
import { beyondCanvas, glyphCanvas } from './glyphCanvas'

export { glyphCanvas }

/** Symbol atlasowy typu obiektu w podanym kolorze. */
export function glyphTexture(type: ObjectType, color: string): THREE.CanvasTexture {
  const map = new THREE.CanvasTexture(glyphCanvas(type, color))
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

/** Podwójny grot: obiekty leżą dalej na linii widzenia, poza skalą sceny. */
export function beyondTexture(color: string): THREE.CanvasTexture {
  const map = new THREE.CanvasTexture(beyondCanvas(color))
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

/** Sprite znacznika o stałej wielkości na ekranie (ok. 3% wysokości kadru). */
export function glyphSprite(map: THREE.Texture, scale = 0.03): THREE.Sprite {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false, sizeAttenuation: false }))
  sprite.scale.setScalar(scale)
  sprite.renderOrder = 5
  return sprite
}
