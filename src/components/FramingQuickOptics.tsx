// Pola szybkiej konfiguracji w kadrowaniu (ładowane leniwie: lista kamer nie trafia do startowego JS).
import cameras from '../data/cameras.json'
import reducers from '../data/reducers.json'
import { useStore, type QuickOptics } from '../state/store'
import { NumField } from './NumField'
import { Select } from './Select'

const CUSTOM = 'custom'
const REDUCER_OPTIONS = reducers.map((r) => ({ value: String(r.factor), label: `×${r.factor}` }))

export default function FramingQuickOptics({ value, onChange }: { value: QuickOptics; onChange: (patch: Partial<QuickOptics>) => void }) {
  const savedCameras = useStore((s) => s.savedCameras)
  const known = value.cameraId !== CUSTOM && (savedCameras.some((c) => c.id === value.cameraId) || cameras.some((c) => c.id === value.cameraId))
  const cameraOptions = [
    ...savedCameras.map((c) => ({ value: c.id, label: c.name, group: 'Moje kamery' })),
    ...cameras.map((c) => ({ value: c.id, label: `${c.brand} ${c.model}` })),
    { value: CUSTOM, label: 'Własna…' },
  ]
  const pickCamera = (id: string) => {
    const own = savedCameras.find((c) => c.id === id)
    const c = cameras.find((x) => x.id === id)
    if (own) onChange({ cameraId: own.id, widthPx: own.widthPx, heightPx: own.heightPx, pixelUm: own.pixelUm })
    else if (c) onChange({ cameraId: c.id, widthPx: c.resolutionXPx, heightPx: c.resolutionYPx, pixelUm: c.pixelSizeUm })
    else onChange({ cameraId: CUSTOM })
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
      <NumField label="Apertura" unit="mm" value={value.apertureMm} onChange={(v) => onChange({ apertureMm: v })} />
      <NumField label="Ogniskowa" unit="mm" value={value.focalLengthMm} onChange={(v) => onChange({ focalLengthMm: v })} />
      <label className="field" style={{ gridColumn: '1 / -1' }}>
        <span className="label">Reduktor / korektor</span>
        <Select className="control figures" style={{ fontSize: 11 }} value={String(value.reducer)} ariaLabel="Reduktor / korektor" options={REDUCER_OPTIONS} onChange={(v) => onChange({ reducer: Number(v) })} />
      </label>
      <label className="field" style={{ gridColumn: '1 / -1' }}>
        <span className="label">Kamera</span>
        <Select className="control figures" style={{ fontSize: 11 }} value={known ? value.cameraId : CUSTOM} ariaLabel="Kamera" options={cameraOptions} onChange={pickCamera} />
      </label>
      {!known && (<>
        <NumField label="Szerokość" unit="px" value={value.widthPx} onChange={(v) => onChange({ widthPx: v })} />
        <NumField label="Wysokość" unit="px" value={value.heightPx} onChange={(v) => onChange({ heightPx: v })} />
        <NumField label="Piksel" unit="µm" step={0.01} value={value.pixelUm} onChange={(v) => onChange({ pixelUm: v })} />
      </>)}
    </div>
  )
}
