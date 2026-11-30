// Wybrany obiekt w oknie „Pozycja 3D”: ten sam układ dla wycinka zdjęcia (lista obiektów zdjęcia) i dla obiektu wybranego
// bez zdjęcia (kliknięcie kropki w scenie): miniatura, przybliżenie, odległość i opis z Wikipedii jak w szczegółach obiektu.
import { ExternalLink, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { DSO } from '../../lib/catalog'
import { fmtDistance } from '../../lib/format'
import { catalogDistanceSummary } from '../../lib/photo'
import { fetchWikiSummary, type WikiSummary } from '../../lib/services'
import { CloseButton } from '../CloseButton'
import { Thumb } from '../Thumb'

/** Opis z Wikipedii z odnośnikiem (CC BY-SA); `hideMissing`: bez artykułu, także w trakcie pobierania, nic nie pokazuje. */
function ObjectDescription({ object, hideMissing }: { object: DSO; hideMissing: boolean }) {
  const [wiki, setWiki] = useState<{ id: string; data: WikiSummary | null } | null>(null)
  useEffect(() => {
    let alive = true
    fetchWikiSummary(object.wikiPl, object.wikiEn, object.namesEn[0] ?? '')
      .then((data) => alive && setWiki({ id: object.id, data }))
      .catch(() => alive && setWiki({ id: object.id, data: null }))
    return () => { alive = false }
  }, [object])
  const w = wiki?.id === object.id ? wiki.data : undefined
  if (!w) return hideMissing ? null : <p className="pw-description dim">{w === undefined ? 'Pobieranie opisu z Wikipedii…' : 'Brak artykułu w Wikipedii dla tego obiektu.'}</p>
  return <div className="pw-description">
    <p>{w.extract}</p>
    {w.url && <a href={w.url} target="_blank" rel="noopener noreferrer">Wikipedia ({w.lang === 'pl' ? 'polska' : 'angielska'}): {w.title} <ExternalLink size={10} aria-hidden /></a>}
  </div>
}

interface CardProps {
  thumb: ReactNode
  id: string
  distLy: number | null
  /** Odległość z niepewnością, zakresem i metodą. */
  summary: string
  zoomed: boolean
  onZoom(): void
  /** Obiekt katalogu do opisu; wycinek spoza katalogu nie ma opisu. */
  object?: DSO
  hideMissingDescription?: boolean
}

export function SelectedObjectCard({ thumb, id, distLy, summary, zoomed, onZoom, object, hideMissingDescription = false }: CardProps) {
  return <section className="pw-selection" aria-label="Wybrany obiekt">
    <div className="pw-selected">
      <button type="button" className="pw-zoom" onClick={onZoom} aria-label={zoomed ? 'Oddal widok' : 'Przybliż obiekt'} title={zoomed ? 'Oddal widok' : 'Przybliż obiekt'}>
        {zoomed ? <ZoomOut size={15} aria-hidden /> : <ZoomIn size={15} aria-hidden />}
      </button>
      {thumb}
      <div className="pw-selected-meta">
        <strong>{id}</strong>
        <span className="figures">≈ {fmtDistance(distLy)}</span>
      </div>
    </div>
    <p>{summary}</p>
    {object && <ObjectDescription object={object} hideMissing={hideMissingDescription} />}
  </section>
}

/** Obiekt wybrany bez zdjęcia: okno jak dla wycinka, otwierane kliknięciem kropki obiektu w scenie. */
export function ObjectPanel({ object, onZoom, onClose }: { object: DSO; onZoom(zoom: boolean): void; onClose(): void }) {
  const [zoomed, setZoomed] = useState(false)
  return <aside className="photo-window-panel object-window-panel" aria-label={`Wybrany obiekt: ${object.id}`}>
    <div className="pw-heading pw-heading-close">
      <span className="pw-eyebrow">WYBRANY OBIEKT</span>
      <CloseButton label="Zamknij okno obiektu" onClick={onClose} />
    </div>
    <SelectedObjectCard thumb={<Thumb object={object} className="thumb pw-thumb" />} id={object.id} distLy={object.distLy}
      summary={catalogDistanceSummary(object)} zoomed={zoomed} onZoom={() => { onZoom(!zoomed); setZoomed(!zoomed) }} object={object} />
  </aside>
}
