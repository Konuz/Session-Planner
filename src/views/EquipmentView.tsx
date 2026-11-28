import { Check, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import cameras from '../data/cameras.json'
import reducers from '../data/reducers.json'
import telescopes from '../data/telescopes.json'
import { computeOptics, sampling } from '../lib/astro'
import { displayName } from '../lib/catalog'
import { fmtNum, fmtSize } from '../lib/format'
import { readOwnPhoto } from '../lib/ownPhotoStorage'
import { download } from '../lib/planExport'
import { Select } from '../components/Select'
import { useActionFeedback } from '../components/useActionFeedback'
import { backupFileName, backupText, parseBackup, restoreBackup } from '../state/backup'
import { useCatalog } from '../state/data'
import { EMPTY_CAMERA, EMPTY_TELESCOPE, nextSetName, previewEquipment, type CameraDraft, type TelescopeDraft } from '../state/equipmentDraft'
import { useStore } from '../state/store'

const SHOWCASE = ['M 31', 'M 42', 'NGC 7000', 'M 33', 'M 51', 'M 27', 'M 13', 'NGC 6888']
const REDUCER_OPTIONS = reducers.map((r) => ({ value: String(r.factor), label: `×${r.factor}` }))
const BINNING_OPTIONS = [1, 2, 3, 4].map((b) => ({ value: String(b), label: `${b}×${b}` }))
const SENSOR_OPTIONS = [{ value: 'mono', label: 'Mono' }, { value: 'color', label: 'Kolor' }]

/** Formularz „Dodaj”: nowy zestaw albo sam teleskop lub sama kamera bieżącego zestawu. */
type AddMode = 'set' | 'telescope' | 'camera'

/** `value` null: puste pole; `onClear` dostaje pole puste albo z liczbą ≤ 0 (bez niego takie wpisy są pomijane). */
function NumField({ label, value, onChange, onClear, step = 1, min = 0, unit }: { label: string; value: number | null; onChange: (v: number) => void; onClear?: () => void; step?: number; min?: number; unit?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label className="field">
      <span className="label">{label}{unit ? ` [${unit}]` : ''}</span>
      <input
        className="control figures"
        type="number"
        step={step}
        min={min}
        value={draft ?? (value === null ? '' : String(value))}
        onChange={(e) => {
          const raw = e.target.value
          setDraft(raw)
          const n = Number(raw)
          if (raw.trim() !== '' && Number.isFinite(n) && n > 0) onChange(n)
          else onClear?.()
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  )
}

export default function EquipmentView() {
  const eq = useStore((s) => s.equipment)
  const set = useStore((s) => s.setEquipment)
  const equipmentSets = useStore((s) => s.equipmentSets)
  const activeEquipmentSetId = useStore((s) => s.activeEquipmentSetId)
  const addEquipmentSet = useStore((s) => s.addEquipmentSet)
  const removeEquipmentSet = useStore((s) => s.removeEquipmentSet)
  const selectEquipmentSet = useStore((s) => s.selectEquipmentSet)
  const renameEquipmentSet = useStore((s) => s.renameEquipmentSet)
  const activeSet = equipmentSets.find((item) => item.id === activeEquipmentSetId) ?? equipmentSets[0]
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const renameButton = useRef<HTMLButtonElement>(null)
  const savedTelescopes = useStore((s) => s.savedTelescopes)
  const savedCameras = useStore((s) => s.savedCameras)
  const addTelescope = useStore((s) => s.addTelescope)
  const removeTelescope = useStore((s) => s.removeTelescope)
  const addCamera = useStore((s) => s.addCamera)
  const removeCamera = useStore((s) => s.removeCamera)
  const savedTelescope = savedTelescopes.find((item) => item.id === eq.telescopeId)
  const savedCamera = savedCameras.find((item) => item.id === eq.cameraId)
  const [adding, setAdding] = useState<AddMode | null>(null)
  const [setName, setSetName] = useState('')
  const [newSetSeeing, setNewSetSeeing] = useState(eq.seeingArcsec)
  const [telescopeDraft, setTelescopeDraft] = useState<TelescopeDraft>(EMPTY_TELESCOPE)
  const [cameraDraft, setCameraDraft] = useState<CameraDraft>(EMPTY_CAMERA)
  const telescopeDraftOn = adding === 'set' || adding === 'telescope'
  const cameraDraftOn = adding === 'set' || adding === 'camera'
  // Prawa kolumna pokazuje sprzęt z formularza; null, dopóki formularz jest niekompletny (wtedy też Zatwierdź nieaktywne).
  const shown = adding ? previewEquipment(eq, telescopeDraftOn ? telescopeDraft : null, cameraDraftOn ? cameraDraft : null) : eq
  const addButtons = useRef<Partial<Record<AddMode, HTMLButtonElement | null>>>({})
  const lastAdding = useRef<AddMode | null>(null)
  const { catalog } = useCatalog()
  const optics = useMemo(
    () => shown && computeOptics({ apertureMm: shown.apertureMm, focalLengthMm: shown.focalLengthMm, reducer: shown.reducer, widthPx: shown.widthPx, heightPx: shown.heightPx, pixelUm: shown.pixelUm, binning: shown.binning }),
    [shown],
  )
  const seeing = adding === 'set' ? newSetSeeing : eq.seeingArcsec
  const samp = optics && sampling(optics.scaleArcsecPx, seeing)
  const showcase = useMemo(() => (catalog ? SHOWCASE.map((id) => catalog.find((o) => o.id === id)).filter((o) => o !== undefined) : []), [catalog])
  const renameLabel = nameDraft === null ? 'Zmień nazwę zestawu' : 'Zatwierdź nazwę zestawu'
  const { feedback, confirm: confirmAction } = useActionFeedback()
  const backupInput = useRef<HTMLInputElement>(null)
  const [restoring, setRestoring] = useState(false)
  const [backupMessage, setBackupMessage] = useState<{ text: string; error: boolean } | null>(null)

  const saveBackup = () => {
    const now = Date.now()
    download(backupFileName(now), backupText(now), 'application/json')
    confirmAction('backup', 'Rozpoczęto pobieranie kopii.')
  }
  const restore = async (file: File) => {
    setBackupMessage(null)
    setRestoring(true)
    try {
      const backup = parseBackup(await file.text())
      const date = new Date(backup.savedAtMs).toLocaleString('pl-PL')
      if (!confirm(`Przywrócić kopię z ${date}? Obecny plan, sprzęt, lokalizacje i ustawienia zostaną zastąpione.`)) return
      await restoreBackup(backup, async (id) => (await readOwnPhoto(id))?.photoId ?? null)
      setBackupMessage({ text: `Przywrócono kopię z ${date}.`, error: false })
    } catch (error) {
      setBackupMessage({ text: error instanceof Error ? error.message : 'Nie udało się przywrócić kopii.', error: true })
    } finally {
      setRestoring(false)
    }
  }

  const finishRenaming = (save: boolean) => {
    if (save && nameDraft !== null) renameEquipmentSet(nameDraft)
    setNameDraft(null)
    renameButton.current?.focus()
  }

  // Fokus: na początku formularza pole modelu (zestaw: nazwa, autoFocus), po nim z powrotem przycisk „Dodaj”.
  useEffect(() => {
    if (adding === 'telescope' || adding === 'camera') document.getElementById(`${adding}-model`)?.focus()
    if (!adding && lastAdding.current) addButtons.current[lastAdding.current]?.focus()
    lastAdding.current = adding
  }, [adding])

  const startAdding = (mode: AddMode) => {
    setNameDraft(null)
    setSetName(nextSetName(equipmentSets))
    setNewSetSeeing(eq.seeingArcsec)
    setTelescopeDraft(EMPTY_TELESCOPE)
    setCameraDraft(EMPTY_CAMERA)
    setAdding(mode)
  }
  const confirmAdding = () => {
    if (!shown) return
    if (adding === 'set') addEquipmentSet({ name: setName, telescope: telescopeDraft, camera: cameraDraft, seeingArcsec: newSetSeeing })
    else if (adding === 'telescope') addTelescope(telescopeDraft)
    else if (adding === 'camera') addCamera(cameraDraft)
    setAdding(null)
  }
  const draftKeys = (e: KeyboardEvent) => {
    if (!adding) return
    if (e.key === 'Escape') setAdding(null)
    else if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.closest('[data-draft]')) confirmAdding()
    else return
    e.preventDefault()
  }
  const confirmButtons = (
    <>
      <button className="button small primary" disabled={!shown} onClick={confirmAdding}>Zatwierdź</button>
      <button className="button small ghost" onClick={() => setAdding(null)}>Anuluj</button>
    </>
  )

  const telescopeModels = [
    ...savedTelescopes.map((t) => ({ value: t.id, label: `${t.name} - ${t.apertureMm}/${t.focalLengthMm}`, group: 'Moje teleskopy' })),
    ...telescopes.map((t) => ({ value: t.id, label: `${t.brand} ${t.model} - ${t.apertureMm}/${t.focalLengthMm}` })),
  ]
  const cameraModels = [
    ...savedCameras.map((c) => ({ value: c.id, label: `${c.name} - ${c.mono ? 'mono' : 'kolor'}`, group: 'Moje kamery' })),
    ...cameras.map((c) => ({ value: c.id, label: `${c.brand} ${c.model} - ${c.sensorModel ? `${c.sensorModel}, ` : ''}${c.sensor === 'mono' ? 'mono' : 'kolor'}` })),
  ]
  // W formularzu model z listy wypełnia pola; zmiana nazwy lub parametru robi z niego nowy własny (reduktor i binning nie).
  const pickTelescope = (v: string) => {
    const own = savedTelescopes.find((x) => x.id === v)
    const t = telescopes.find((x) => x.id === v)
    if (own) setTelescopeDraft({ pickedId: own.id, name: own.name, apertureMm: own.apertureMm, focalLengthMm: own.focalLengthMm, reducer: own.reducer })
    else if (t) setTelescopeDraft((d) => ({ pickedId: t.id, name: `${t.brand} ${t.model}`, apertureMm: t.apertureMm, focalLengthMm: t.focalLengthMm, reducer: d.reducer }))
  }
  const pickCamera = (v: string) => {
    const own = savedCameras.find((x) => x.id === v)
    const c = cameras.find((x) => x.id === v)
    if (own) setCameraDraft({ pickedId: own.id, name: own.name, widthPx: own.widthPx, heightPx: own.heightPx, pixelUm: own.pixelUm, binning: own.binning, mono: own.mono })
    else if (c) setCameraDraft((d) => ({ pickedId: c.id, name: `${c.brand} ${c.model}`, widthPx: c.resolutionXPx, heightPx: c.resolutionYPx, pixelUm: c.pixelSizeUm, binning: d.binning, mono: c.sensor === 'mono' }))
  }
  const editTelescope = (patch: Partial<TelescopeDraft>) => setTelescopeDraft((d) => ({ ...d, ...patch, pickedId: null }))
  const editCamera = (patch: Partial<CameraDraft>) => setCameraDraft((d) => ({ ...d, ...patch, pickedId: null }))
  const telescopeTyped = telescopeDraft.name !== '' || telescopeDraft.apertureMm !== null || telescopeDraft.focalLengthMm !== null
  const cameraTyped = cameraDraft.name !== '' || cameraDraft.widthPx !== null || cameraDraft.heightPx !== null || cameraDraft.pixelUm !== null

  return (
    <div className="two-col equipment-view">
      <div className="col">
        <section className="card equipment-set" onKeyDown={draftKeys}>
          <h2 className="panel-title">
            {adding === 'set' ? (
              <input autoFocus data-draft className="control" aria-label="Nazwa nowego zestawu" value={setName} placeholder={nextSetName(equipmentSets)} onChange={(e) => setSetName(e.target.value)} />
            ) : (
              <span className="equipment-set-name">{activeSet.name}</span>
            )}
            {adding === 'set' ? confirmButtons : (
              <button className="button small" ref={(el) => { addButtons.current.set = el }} title="Nowy zestaw: wpisz własny sprzęt albo wybierz z listy" disabled={adding !== null} onClick={() => startAdding('set')}>Dodaj zestaw</button>
            )}
          </h2>
          <h3 className="panel-title">Teleskop {adding === 'telescope' ? confirmButtons : (
            <>
              <button className="button small" ref={(el) => { addButtons.current.telescope = el }} title="Nowy teleskop w zestawie: wpisz własny albo wybierz z listy" aria-label="Dodaj teleskop" disabled={adding !== null} onClick={() => startAdding('telescope')}>Dodaj</button>
              <button className="button small ghost" aria-label="Usuń własny teleskop" disabled={!savedTelescope || adding !== null} onClick={() => { if (savedTelescope && confirm(`Usunąć zapisany teleskop „${savedTelescope.name}”?`)) removeTelescope() }}>Usuń</button>
            </>
          )}</h3>
          {telescopeDraftOn ? (
            <div className="form-grid" key="telescope-draft" data-draft>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="label" htmlFor="telescope-model">Model</label>
                <Select
                  id="telescope-model"
                  className="control"
                  value={telescopeDraft.pickedId ?? ''}
                  ariaLabel="Model teleskopu"
                  options={[{ value: '', label: telescopeTyped ? 'Nowy własny teleskop' : 'Wybierz z listy albo wpisz poniżej', disabled: true }, ...telescopeModels]}
                  onChange={pickTelescope}
                />
              </div>
              <label className="field" style={{ gridColumn: '1 / -1' }}><span className="label">Nazwa</span><input className="control" value={telescopeDraft.name} placeholder="np. Newton 150/750" onChange={(e) => editTelescope({ name: e.target.value })} /></label>
              <NumField label="Apertura" unit="mm" value={telescopeDraft.apertureMm} onChange={(v) => editTelescope({ apertureMm: v })} onClear={() => editTelescope({ apertureMm: null })} />
              <NumField label="Ogniskowa" unit="mm" value={telescopeDraft.focalLengthMm} onChange={(v) => editTelescope({ focalLengthMm: v })} onClear={() => editTelescope({ focalLengthMm: null })} />
              <label className="field">
                <span className="label">Reduktor / korektor</span>
                <Select className="control" value={String(telescopeDraft.reducer)} ariaLabel="Reduktor / korektor" options={REDUCER_OPTIONS} onChange={(v) => setTelescopeDraft((d) => ({ ...d, reducer: Number(v) }))} />
              </label>
            </div>
          ) : (
            <div className="form-grid">
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="label" htmlFor="telescope-model">Model</label>
                <div className="equipment-telescope-model">
                  <Select
                    id="telescope-model"
                    className="control"
                    value={savedTelescope || telescopes.some((t) => t.id === eq.telescopeId) ? eq.telescopeId : 'custom'}
                    ariaLabel="Model teleskopu"
                    options={[
                      ...telescopeModels,
                      {
                        value: 'custom',
                        label: eq.telescopeId === 'custom' ? `${eq.telescopeName.trim() || 'Własny teleskop'} - ${eq.apertureMm}/${eq.focalLengthMm}` : 'Własny…',
                      },
                    ]}
                    onChange={(v) => {
                      const t = telescopes.find((x) => x.id === v)
                      const own = savedTelescopes.find((x) => x.id === v)
                      if (own) set({ telescopeId: own.id, telescopeName: own.name, apertureMm: own.apertureMm, focalLengthMm: own.focalLengthMm, reducer: own.reducer })
                      else if (t) set({ telescopeId: t.id, telescopeName: `${t.brand} ${t.model}`, apertureMm: t.apertureMm, focalLengthMm: t.focalLengthMm })
                      else set({ telescopeId: 'custom', telescopeName: 'Własny teleskop' })
                    }}
                  />
                  {(eq.telescopeId === 'custom' || savedTelescope) && (
                    <button
                      className="button small icon-button"
                      type="button"
                      title="Zmień nazwę teleskopu"
                      aria-label="Zmień nazwę teleskopu"
                      onClick={() => {
                        const telescopeName = prompt('Nazwa teleskopu', eq.telescopeName)?.trim()
                        if (telescopeName) set({ telescopeName })
                      }}
                    >
                      <Pencil size={16} aria-hidden />
                    </button>
                  )}
                </div>
              </div>
              <NumField label="Apertura" unit="mm" value={eq.apertureMm} onChange={(v) => set({ apertureMm: v, telescopeId: savedTelescope ? eq.telescopeId : 'custom' })} />
              <NumField label="Ogniskowa" unit="mm" value={eq.focalLengthMm} onChange={(v) => set({ focalLengthMm: v, telescopeId: savedTelescope ? eq.telescopeId : 'custom' })} />
              <label className="field">
                <span className="label">Reduktor / korektor</span>
                <Select
                  className="control"
                  value={String(eq.reducer)}
                  ariaLabel="Reduktor / korektor"
                  options={REDUCER_OPTIONS}
                  onChange={(v) => set({ reducer: Number(v) })}
                />
              </label>
            </div>
          )}
          <h3 className="panel-title">Kamera {adding === 'camera' ? confirmButtons : (
            <>
              <button className="button small" ref={(el) => { addButtons.current.camera = el }} title="Nowa kamera w zestawie: wpisz własną albo wybierz z listy" aria-label="Dodaj kamerę" disabled={adding !== null} onClick={() => startAdding('camera')}>Dodaj</button>
              <button className="button small ghost" aria-label="Usuń własną kamerę" disabled={!savedCamera || adding !== null} onClick={() => { if (savedCamera && confirm(`Usunąć zapisaną kamerę „${savedCamera.name}”?`)) removeCamera() }}>Usuń</button>
            </>
          )}</h3>
          {cameraDraftOn ? (
            <div className="form-grid" key="camera-draft" data-draft>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="label" htmlFor="camera-model">Model</label>
                <Select
                  id="camera-model"
                  className="control"
                  value={cameraDraft.pickedId ?? ''}
                  ariaLabel="Model kamery"
                  options={[{ value: '', label: cameraTyped ? 'Nowa własna kamera' : 'Wybierz z listy albo wpisz poniżej', disabled: true }, ...cameraModels]}
                  onChange={pickCamera}
                />
              </div>
              <label className="field" style={{ gridColumn: '1 / -1' }}><span className="label">Nazwa</span><input className="control" value={cameraDraft.name} placeholder="np. ASI 2600MM" onChange={(e) => editCamera({ name: e.target.value })} /></label>
              <NumField label="Szerokość" unit="px" value={cameraDraft.widthPx} onChange={(v) => editCamera({ widthPx: v })} onClear={() => editCamera({ widthPx: null })} />
              <NumField label="Wysokość" unit="px" value={cameraDraft.heightPx} onChange={(v) => editCamera({ heightPx: v })} onClear={() => editCamera({ heightPx: null })} />
              <NumField label="Piksel" unit="µm" step={0.01} value={cameraDraft.pixelUm} onChange={(v) => editCamera({ pixelUm: v })} onClear={() => editCamera({ pixelUm: null })} />
              <label className="field"><span className="label">Matryca</span><Select className="control" value={cameraDraft.mono ? 'mono' : 'color'} ariaLabel="Matryca" options={SENSOR_OPTIONS} onChange={(v) => editCamera({ mono: v === 'mono' })} /></label>
              <label className="field">
                <span className="label">Binning</span>
                <Select className="control" value={String(cameraDraft.binning)} ariaLabel="Binning" options={BINNING_OPTIONS} onChange={(v) => setCameraDraft((d) => ({ ...d, binning: Number(v) }))} />
              </label>
              <NumField label="Seeing" unit="″" step={0.1} value={seeing} onChange={(v) => adding === 'set' ? setNewSetSeeing(v) : set({ seeingArcsec: v })} />
            </div>
          ) : (
            <div className="form-grid">
              <label className="field" style={{ gridColumn: '1 / -1' }}>
                <span className="label">Model</span>
                <Select
                  className="control"
                  value={savedCamera || cameras.some((c) => c.id === eq.cameraId) ? eq.cameraId : 'custom'}
                  ariaLabel="Model kamery"
                  options={[
                    ...cameraModels,
                    { value: 'custom', label: 'Własna…' },
                  ]}
                  onChange={(v) => {
                    const c = cameras.find((x) => x.id === v)
                    const own = savedCameras.find((x) => x.id === v)
                    if (own) set({ cameraId: own.id, cameraName: own.name, widthPx: own.widthPx, heightPx: own.heightPx, pixelUm: own.pixelUm, binning: own.binning, mono: own.mono })
                    else if (c) set({ cameraId: c.id, cameraName: `${c.brand} ${c.model}`, widthPx: c.resolutionXPx, heightPx: c.resolutionYPx, pixelUm: c.pixelSizeUm, mono: c.sensor === 'mono' })
                    else set({ cameraId: 'custom', cameraName: 'Własna kamera' })
                  }}
                />
              </label>
              {(eq.cameraId === 'custom' || savedCamera) && <label className="field" style={{ gridColumn: '1 / -1' }}><span className="label">Nazwa</span><input className="control" value={eq.cameraName} onChange={(e) => set({ cameraName: e.target.value })} onBlur={() => set({ cameraName: eq.cameraName.trim() || 'Własna kamera' })} /></label>}
              <NumField label="Szerokość" unit="px" value={eq.widthPx} onChange={(v) => set({ widthPx: v, cameraId: savedCamera ? eq.cameraId : 'custom' })} />
              <NumField label="Wysokość" unit="px" value={eq.heightPx} onChange={(v) => set({ heightPx: v, cameraId: savedCamera ? eq.cameraId : 'custom' })} />
              <NumField label="Piksel" unit="µm" step={0.01} value={eq.pixelUm} onChange={(v) => set({ pixelUm: v, cameraId: savedCamera ? eq.cameraId : 'custom' })} />
              {(eq.cameraId === 'custom' || savedCamera) && <label className="field"><span className="label">Matryca</span><Select className="control" value={eq.mono ? 'mono' : 'color'} ariaLabel="Matryca" options={SENSOR_OPTIONS} onChange={(v) => set({ mono: v === 'mono' })} /></label>}
              <label className="field">
                <span className="label">Binning</span>
                <Select
                  className="control"
                  value={String(eq.binning)}
                  ariaLabel="Binning"
                  options={BINNING_OPTIONS}
                  onChange={(v) => set({ binning: Number(v) })}
                />
              </label>
              <NumField label="Seeing" unit="″" step={0.1} value={eq.seeingArcsec} onChange={(v) => set({ seeingArcsec: v })} />
            </div>
          )}
        </section>
      </div>

      <div className="col">
        <section className="card">
          <h2 className="panel-title">Parametry zestawu <span className="sub">{shown ? `${shown.telescopeName} + ${shown.cameraName}` : 'uzupełnij formularz'}</span></h2>
          <div className="equipment-set-picker">
            {nameDraft === null ? (
              <Select
                className="control"
                ariaLabel="Aktywny zestaw"
                disabled={adding !== null}
                value={activeEquipmentSetId}
                options={equipmentSets.map((item) => ({ value: item.id, label: item.name }))}
                onChange={(v) => selectEquipmentSet(v)}
              />
            ) : (
              <input
                autoFocus
                className="control"
                aria-label="Nazwa zestawu"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== 'Escape') return
                  e.preventDefault()
                  finishRenaming(e.key === 'Enter')
                }}
              />
            )}
            <button
              className="button small icon-button"
              type="button"
              ref={renameButton}
              title={renameLabel}
              aria-label={renameLabel}
              disabled={adding !== null}
              onClick={() => nameDraft === null ? setNameDraft(activeSet.name) : finishRenaming(true)}
            >
              {nameDraft === null ? <Pencil size={16} aria-hidden /> : <Check size={16} aria-hidden />}
            </button>
            <button
              className="button ghost icon-button"
              style={{ color: 'var(--bad)' }}
              type="button"
              title="Usuń zestaw"
              aria-label="Usuń zestaw"
              disabled={equipmentSets.length === 1 || adding !== null}
              onClick={() => {
                if (!confirm(`Usunąć zestaw „${activeSet.name}”?`)) return
                setNameDraft(null)
                removeEquipmentSet()
              }}
            >
              <Trash2 size={17} aria-hidden="true" />
            </button>
          </div>
          <div className="stat-grid">
            <div className="stat"><div className="label">Ogniskowa efektywna</div><div className="v">{optics ? `${fmtNum(optics.focalMm, 0)} mm` : '—'}</div></div>
            <div className="stat"><div className="label">Światłosiła</div><div className="v">{optics ? `f/${fmtNum(optics.fRatio, 2)}` : '—'}</div></div>
            <div className="stat"><div className="label">Pole widzenia</div><div className="v">{optics ? `${fmtNum(optics.fovWdeg, 2)}° × ${fmtNum(optics.fovHdeg, 2)}°` : '—'}</div></div>
            <div className="stat"><div className="label">Matryca</div><div className="v">{optics ? `${fmtNum(optics.sensorWmm, 1)} × ${fmtNum(optics.sensorHmm, 1)} mm` : '—'}</div></div>
            <div className="stat"><div className="label">Skala</div><div className="v">{optics ? `${fmtNum(optics.scaleArcsecPx, 2)}″/px` : '—'}</div></div>
            <div className="stat">
              <div className="label">Próbkowanie przy {fmtNum(seeing, 1)}″</div>
              <div className="v" style={{ color: samp === null ? undefined : samp === 'optymalne' ? 'var(--ok)' : 'var(--warn)' }}>{samp ?? '—'}</div>
            </div>
          </div>
          <p className="dim" style={{ fontSize: 12, marginTop: 12 }}>
            Próbkowanie optymalne, gdy skala mieści się między 1/3 a 2/3 seeingu. Pole widzenia: 2·atan(matryca / 2F).
          </p>
        </section>

        <section className="card">
          <h2 className="panel-title">Jak mieszczą się popularne cele</h2>
          <table className="table">
            <tbody>
              {showcase.map((o) => {
                const fill = optics ? o.majArcmin / 60 / Math.max(optics.fovWdeg, optics.fovHdeg) : 0
                return (
                  <tr key={o.i}>
                    <td className="mono">{o.id}</td>
                    <td className="dim">{displayName(o)}</td>
                    <td className="mono">{fmtSize(o.majArcmin, o.minArcmin)}</td>
                    <td style={{ width: '34%' }}>
                      <div className="progress" style={{ marginTop: 0 }}><div style={{ width: `${Math.min(100, fill * 100)}%`, background: fill > 1 ? 'var(--warn)' : undefined }} /></div>
                    </td>
                    <td className="mono" style={{ color: fill > 1 ? 'var(--warn)' : fill < 0.15 ? 'var(--text-dim)' : 'var(--ok)', whiteSpace: 'nowrap' }}>
                      {!optics ? '—' : fill > 1 ? `mozaika ×${Math.ceil(fill)}` : `${Math.round(fill * 100)}%`}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2 className="panel-title">Kopia zapasowa</h2>
          <p className="dim" style={{ fontSize: 12 }}>
            Plik JSON z planem, lokalizacjami, zestawami sprzętu, horyzontem, ulubionymi i ustawieniami. Nie zawiera zdjęć własnych ani projektu Obserwatorium 3D.
          </p>
          <div className="backup-actions">
            <button className="button primary" data-confirmed={feedback?.action === 'backup' || undefined} onClick={saveBackup}>Zapisz kopię</button>
            <button className="button" disabled={restoring} onClick={() => backupInput.current?.click()}>{restoring ? 'Przywracanie…' : 'Przywróć kopię'}</button>
            <input ref={backupInput} type="file" accept=".json,application/json" hidden onChange={async (event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) await restore(file)
            }} />
            <span className="action-status" role="status">{feedback?.message}</span>
          </div>
          {backupMessage && <p className={backupMessage.error ? undefined : 'dim'} role={backupMessage.error ? 'alert' : 'status'} style={{ fontSize: 12, marginTop: 12, color: backupMessage.error ? 'var(--warn)' : undefined }}>{backupMessage.text}</p>}
        </section>
      </div>
    </div>
  )
}
