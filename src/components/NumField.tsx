import { useState } from 'react'

/** `value` null: puste pole; `onClear` dostaje pole puste albo z liczbą ≤ 0 (bez niego takie wpisy są pomijane). */
export function NumField({ label, value, onChange, onClear, step = 1, min = 0, unit }: { label: string; value: number | null; onChange: (v: number) => void; onClear?: () => void; step?: number; min?: number; unit?: string }) {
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
