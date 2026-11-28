import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_CAMERA, EMPTY_TELESCOPE, previewEquipment, setDraftOf } from './equipmentDraft'
import { DEFAULT_EQUIPMENT, useStore } from './store'

beforeEach(() => {
  useStore.setState(useStore.getInitialState())
})

const newton = { ...EMPTY_TELESCOPE, name: 'Newton 150', apertureMm: 150, focalLengthMm: 750, reducer: 0.8 }
const aresC = { ...EMPTY_CAMERA, name: 'Ares-C', widthPx: 3008, heightPx: 3008, pixelUm: 4.2, binning: 2, mono: false }

describe('własne teleskopy i kamery', () => {
  it('zapisuje i modyfikuje teleskop bez zmiany kamery', () => {
    useStore.getState().addTelescope(newton)
    const id = useStore.getState().equipment.telescopeId
    expect(useStore.getState().savedTelescopes).toEqual([{ id, name: 'Newton 150', apertureMm: 150, focalLengthMm: 750, reducer: 0.8 }])
    useStore.getState().setEquipment({ focalLengthMm: 700 })

    expect(useStore.getState().savedTelescopes[0]).toMatchObject({ id, focalLengthMm: 700 })
    expect(useStore.getState().equipment.cameraId).toBe(DEFAULT_EQUIPMENT.cameraId)

    useStore.getState().removeTelescope()
    expect(useStore.getState().savedTelescopes).toEqual([])
    expect(useStore.getState().equipment).toMatchObject({ telescopeId: 'custom', telescopeName: 'Newton 150', focalLengthMm: 700 })
  })

  it('zapisuje i modyfikuje kamerę bez zmiany teleskopu', () => {
    useStore.getState().addCamera(aresC)
    const id = useStore.getState().equipment.cameraId
    expect(useStore.getState().savedCameras).toEqual([{ id, name: 'Ares-C', widthPx: 3008, heightPx: 3008, pixelUm: 4.2, binning: 2, mono: false }])
    useStore.getState().setEquipment({ pixelUm: 3.76 })

    expect(useStore.getState().savedCameras[0]).toMatchObject({ id, pixelUm: 3.76 })
    expect(useStore.getState().equipment.telescopeId).toBe(DEFAULT_EQUIPMENT.telescopeId)

    useStore.getState().removeCamera()
    expect(useStore.getState().savedCameras).toEqual([])
    expect(useStore.getState().equipment).toMatchObject({ cameraId: 'custom', cameraName: 'Ares-C', pixelUm: 3.76 })
  })

  it('model z listy bez zmian podpina, a zmieniony zapisuje jako nowy własny', () => {
    useStore.getState().addTelescope(newton)
    const own = useStore.getState().savedTelescopes[0]
    useStore.getState().addTelescope({ ...newton, pickedId: own.id, reducer: 1 })
    expect(useStore.getState().savedTelescopes).toEqual([own])
    expect(useStore.getState().equipment).toMatchObject({ telescopeId: own.id, reducer: 1 })

    useStore.getState().addTelescope({ ...EMPTY_TELESCOPE, pickedId: 'sky-watcher-evostar-72ed', name: 'Sky-Watcher Evostar 72ED', apertureMm: 72, focalLengthMm: 420 })
    expect(useStore.getState().savedTelescopes).toEqual([own])
    expect(useStore.getState().equipment.telescopeId).toBe('sky-watcher-evostar-72ed')

    useStore.getState().addTelescope({ ...newton, name: 'Newton 150 z korektorem', reducer: 0.9 })
    expect(useStore.getState().savedTelescopes.map((item) => item.name)).toEqual(['Newton 150', 'Newton 150 z korektorem'])
    expect(useStore.getState().savedTelescopes[0]).toEqual(own)
  })

  it('niekompletny formularz nie zmienia sprzętu', () => {
    const before = useStore.getState()
    useStore.getState().addTelescope({ ...newton, apertureMm: null })
    useStore.getState().addCamera({ ...aresC, name: '  ' })
    useStore.getState().addEquipmentSet({ name: 'Nowy', telescope: EMPTY_TELESCOPE, camera: aresC, seeingArcsec: 2.5 })
    expect(useStore.getState()).toEqual(before)
  })

  it('zachowuje parametry zestawu po zmianie i usunięciu jego modelu w innym zestawie', () => {
    useStore.getState().addTelescope({ ...setDraftOf(useStore.getState().equipment).telescope, pickedId: null })
    const firstId = useStore.getState().activeEquipmentSetId
    useStore.getState().addEquipmentSet(setDraftOf(useStore.getState().equipment))
    const secondId = useStore.getState().activeEquipmentSetId
    useStore.getState().setEquipment({ focalLengthMm: 750 })

    useStore.getState().selectEquipmentSet(firstId)
    useStore.getState().setEquipment({ seeingArcsec: 3 })
    expect(useStore.getState().equipment.focalLengthMm).toBe(250)
    expect(useStore.getState().savedTelescopes[0].focalLengthMm).toBe(750)
    useStore.getState().removeTelescope()

    useStore.getState().selectEquipmentSet(secondId)
    expect(useStore.getState().equipment).toMatchObject({ telescopeId: 'custom', focalLengthMm: 750 })
  })
})

describe('dodawanie zestawów', () => {
  it('tworzy aktywny zestaw z formularza, zapisuje własną kamerę i nie zmienia seeingu poprzedniego', () => {
    useStore.getState().setEquipment({ seeingArcsec: 3.2 })
    const first = useStore.getState().equipmentSets[0]
    const telescope = { ...EMPTY_TELESCOPE, pickedId: 'sky-watcher-evostar-72ed', name: 'Sky-Watcher Evostar 72ED', apertureMm: 72, focalLengthMm: 420 }
    useStore.getState().addEquipmentSet({ name: '  Szerokie pole  ', telescope, camera: aresC, seeingArcsec: 3.4 })

    const s = useStore.getState()
    expect(s.equipmentSets).toHaveLength(2)
    expect(s.equipmentSets[0]).toEqual(first)
    expect(s.equipmentSets[1]).toMatchObject({ id: s.activeEquipmentSetId, name: 'Szerokie pole', equipment: s.equipment })
    expect(s.savedTelescopes).toEqual([])
    expect(s.savedCameras).toEqual([{ id: s.equipment.cameraId, name: 'Ares-C', widthPx: 3008, heightPx: 3008, pixelUm: 4.2, binning: 2, mono: false }])
    expect(s.equipment).toMatchObject({ telescopeId: 'sky-watcher-evostar-72ed', focalLengthMm: 420, cameraName: 'Ares-C', binning: 2, seeingArcsec: 3.4 })
    expect(s.equipmentSets[0].equipment.seeingArcsec).toBe(3.2)
  })

  it('pusta nazwa daje kolejną nazwę „Zestaw N”', () => {
    useStore.getState().addEquipmentSet(setDraftOf(useStore.getState().equipment, ' '))
    expect(useStore.getState().equipmentSets.map((item) => item.name)).toEqual(['Zestaw 1', 'Zestaw 2'])
  })

  it('podgląd liczy sprzęt z formularza bez zapisu', () => {
    const eq = useStore.getState().equipment
    expect(previewEquipment(eq, EMPTY_TELESCOPE, null)).toBeNull()
    expect(previewEquipment(eq, newton, null)).toMatchObject({ focalLengthMm: 750, reducer: 0.8, cameraId: eq.cameraId })
    expect(previewEquipment(eq, newton, { ...aresC, pixelUm: null })).toBeNull()
    expect(previewEquipment(eq, null, aresC)).toMatchObject({ telescopeId: eq.telescopeId, pixelUm: 4.2, mono: false })
    expect(useStore.getState().savedTelescopes).toEqual([])
  })
})

describe('usuwanie zestawów', () => {
  it('przełącza sprzęt po usunięciu aktywnego zestawu i zachowuje unikalne ID przy dodawaniu', () => {
    const firstId = useStore.getState().activeEquipmentSetId
    useStore.getState().addEquipmentSet(setDraftOf(useStore.getState().equipment))
    const removedId = useStore.getState().activeEquipmentSetId
    useStore.getState().setEquipment({ focalLengthMm: 750 })
    useStore.getState().addEquipmentSet(setDraftOf(useStore.getState().equipment))
    const thirdId = useStore.getState().activeEquipmentSetId

    useStore.getState().selectEquipmentSet(removedId)
    useStore.getState().removeEquipmentSet()

    expect(useStore.getState().equipmentSets.map((item) => item.id)).toEqual([firstId, thirdId])
    expect(useStore.getState().activeEquipmentSetId).toBe(firstId)
    expect(useStore.getState().equipment.focalLengthMm).toBe(DEFAULT_EQUIPMENT.focalLengthMm)
    useStore.getState().addEquipmentSet(setDraftOf(useStore.getState().equipment))
    const ids = useStore.getState().equipmentSets.map((item) => item.id)
    expect(new Set(ids).size).toBe(3)
  })

  it('zachowuje ostatni zestaw', () => {
    const firstId = useStore.getState().activeEquipmentSetId
    useStore.getState().removeEquipmentSet()
    expect(useStore.getState().equipmentSets.map((item) => item.id)).toEqual([firstId])
    expect(useStore.getState().activeEquipmentSetId).toBe(firstId)
  })
})
