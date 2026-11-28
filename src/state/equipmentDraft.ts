import type { Equipment, EquipmentSet, SavedCamera, SavedTelescope } from './storeHelpers'

/** Teleskop w formularzu „Dodaj”. `pickedId`: model z listy (katalog, „Moje”) wybrany i niezmieniony; null: własny, wpisany albo zmieniony. */
export interface TelescopeDraft {
  pickedId: string | null
  name: string
  apertureMm: number | null
  focalLengthMm: number | null
  reducer: number
}

/** Kamera w formularzu „Dodaj”, jak `TelescopeDraft`. */
export interface CameraDraft {
  pickedId: string | null
  name: string
  widthPx: number | null
  heightPx: number | null
  pixelUm: number | null
  binning: number
  mono: boolean
}

export interface SetDraft {
  name: string
  telescope: TelescopeDraft
  camera: CameraDraft
  seeingArcsec: number
}

/** Pola po „Dodaj”: liczby puste, listy od ×1, 1×1 i mono. */
export const EMPTY_TELESCOPE: TelescopeDraft = { pickedId: null, name: '', apertureMm: null, focalLengthMm: null, reducer: 1 }
export const EMPTY_CAMERA: CameraDraft = { pickedId: null, name: '', widthPx: null, heightPx: null, pixelUm: null, binning: 1, mono: true }

/** Zestaw z bieżącego sprzętu, z podpiętym teleskopem i kamerą. */
export function setDraftOf(eq: Equipment, name = ''): SetDraft {
  return {
    name,
    telescope: { pickedId: eq.telescopeId, name: eq.telescopeName, apertureMm: eq.apertureMm, focalLengthMm: eq.focalLengthMm, reducer: eq.reducer },
    camera: { pickedId: eq.cameraId, name: eq.cameraName, widthPx: eq.widthPx, heightPx: eq.heightPx, pixelUm: eq.pixelUm, binning: eq.binning, mono: eq.mono },
    seeingArcsec: eq.seeingArcsec,
  }
}

export function nextSetName(sets: EquipmentSet[]): string {
  const names = new Set(sets.map((item) => item.name))
  let number = sets.length + 1
  while (names.has(`Zestaw ${number}`)) number++
  return `Zestaw ${number}`
}

/**
 * Sprzęt z teleskopem z formularza albo null, gdy brakuje nazwy lub liczby. Model z listy zostaje podpięty po id,
 * własny dostaje id z `newId` i trafia na listę „Moje teleskopy”.
 */
export function applyTelescopeDraft(eq: Equipment, saved: SavedTelescope[], d: TelescopeDraft, newId: () => string = () => crypto.randomUUID()) {
  const name = d.name.trim()
  if (!name || d.apertureMm === null || d.focalLengthMm === null) return null
  const model: SavedTelescope = { id: d.pickedId ?? newId(), name, apertureMm: d.apertureMm, focalLengthMm: d.focalLengthMm, reducer: d.reducer }
  return {
    equipment: { ...eq, telescopeId: model.id, telescopeName: name, apertureMm: model.apertureMm, focalLengthMm: model.focalLengthMm, reducer: model.reducer },
    savedTelescopes: d.pickedId ? saved : [...saved, model],
  }
}

/** Jak `applyTelescopeDraft`, dla kamery i listy „Moje kamery”. */
export function applyCameraDraft(eq: Equipment, saved: SavedCamera[], d: CameraDraft, newId: () => string = () => crypto.randomUUID()) {
  const name = d.name.trim()
  if (!name || d.widthPx === null || d.heightPx === null || d.pixelUm === null) return null
  const model: SavedCamera = { id: d.pickedId ?? newId(), name, widthPx: d.widthPx, heightPx: d.heightPx, pixelUm: d.pixelUm, binning: d.binning, mono: d.mono }
  return {
    equipment: { ...eq, cameraId: model.id, cameraName: name, widthPx: model.widthPx, heightPx: model.heightPx, pixelUm: model.pixelUm, binning: model.binning, mono: model.mono },
    savedCameras: d.pickedId ? saved : [...saved, model],
  }
}

/** Podgląd sprzętu z formularza (bez zapisu) albo null, gdy formularz niekompletny; null zamiast wersji roboczej zostawia tę część z `eq`. */
export function previewEquipment(eq: Equipment, telescope: TelescopeDraft | null, camera: CameraDraft | null): Equipment | null {
  const withTelescope = telescope ? applyTelescopeDraft(eq, [], telescope, () => '')?.equipment : eq
  if (!withTelescope) return null
  return camera ? applyCameraDraft(withTelescope, [], camera, () => '')?.equipment ?? null : withTelescope
}
