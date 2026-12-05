import { useEffect, useRef, useState } from 'react'
import { getSkyImage, getThumb, thumbFovDeg, thumbImageOptions, thumbSourceInfo, type ThumbSource } from '../lib/thumbs'
import { getOwnSkyImage, OwnPhotoMissingError } from '../lib/ownPhotoImage'
import { useOwnPhotoKey } from '../state/data'
import { useStore } from '../state/store'
import type { DSO } from '../lib/catalog'
import { useObjectUrl } from './useObjectUrl'

/** Miniatura ładowana po pojawieniu się na ekranie. Własne zdjęcie jest wpasowywane w tło przeglądu. */
export function Thumb({ object, className = 'thumb', style, fovDeg, sizePx, followSkySurvey = false }: { object: DSO; className?: string; style?: React.CSSProperties; fovDeg?: number; sizePx?: number; followSkySurvey?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [src, setSrc] = useState<{ key: string; blob: Blob; own?: boolean; nsns?: ThumbSource } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const photoKey = useOwnPhotoKey(object)
  const own = useStore((s) => s.ownPhotos[photoKey])
  const ownId = own?.shown ? own.photoId : ''
  // Mapy gwiazd Gaia DR4 (siatka galaktyczna) składanie miniatur nie obsługuje: wtedy DSS2, jak przy domyślnym niebie.
  const source = useStore((s) => followSkySurvey ? (s.skyLook === 'default' || s.skyLook === 'gaia' ? 'dss2' : s.skyLook) : s.thumbSource)
  // Po oznaczeniu, nie indeksie: wszystkie swobodne pola mają indeks −1.
  const key = `${object.id}:${fovDeg ?? ''}:${sizePx ?? ''}:${ownId}:${source}:${followSkySurvey}`
  const blobUrl = useObjectUrl(src?.key === key && failed !== key ? src.blob : null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ctrl = new AbortController()
    let started = false
    const start = () => {
      if (started) return
      started = true
      setFailed(null)
      const load = async () => {
        // Ten sam środek, pole i rozmiar dla przeglądu i wpasowanego własnego zdjęcia.
        const view = fovDeg
          ? { raDeg: object.raDeg, decDeg: object.decDeg, fovDeg, sizePx: sizePx ?? 400 }
          : { raDeg: object.raDeg, decDeg: object.decDeg, fovDeg: thumbFovDeg(object), sizePx: 224 }
        const opts = thumbImageOptions(source, object.decDeg, view.fovDeg, followSkySurvey ? undefined : view.sizePx, fovDeg ? 0 : 1)
        if (ownId) {
          try {
            const blob = await getOwnSkyImage(photoKey, ownId, view, ctrl.signal, opts)
            if (!ctrl.signal.aborted) setSrc({ key, blob, own: true, nsns: opts.survey === 'dss2' ? undefined : source })
          } catch (e) {
            // Brak rekordu w IndexedDB: indeks wraca do domyślnego zdjęcia, efekt wczyta DSS2.
            if (e instanceof OwnPhotoMissingError) useStore.getState().removeOwnPhoto(photoKey)
            else throw e
          }
          return
        }
        const blob = fovDeg || followSkySurvey
          ? await getSkyImage(view.raDeg, view.decDeg, view.fovDeg, view.sizePx, ctrl.signal, opts)
          : await getThumb(object, ctrl.signal, source)
        if (!ctrl.signal.aborted) setSrc({ key, blob, nsns: opts.survey === 'dss2' ? undefined : source })
      }
      load().catch((e: Error) => {
        if (!ctrl.signal.aborted && e.name !== 'AbortError') setFailed(key)
      })
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && start(), { rootMargin: '200px' })
    io.observe(el)
    return () => {
      io.disconnect()
      ctrl.abort()
    }
  }, [object, key, fovDeg, sizePx, followSkySurvey, ownId, photoKey, source])

  const current = src?.key === key && failed !== key ? blobUrl : null
  const nsnsSurvey = src?.nsns ? thumbSourceInfo(src.nsns) : null
  const background = nsnsSurvey ? `${nsnsSurvey.label} (${nsnsSurvey.credit})` : 'DSS2'
  return (
    <div ref={ref} className={className} style={style}>
      {current ? (
        <>
          <img src={current} alt={`${object.id}, ${src?.own ? `zdjęcie użytkownika wpasowane w ${background}` : `zdjęcie ${background}`}`} title={nsnsSurvey ? `${nsnsSurvey.label} · ${nsnsSurvey.credit}` : undefined} loading="lazy" decoding="async" onError={() => setFailed(key)} />
          {/* Licencja NSNS wymaga podpisu przy obrazie; karty katalogu (bez `fovDeg`) mają go w nagłówku listy. */}
          {src?.key === key && nsnsSurvey && fovDeg && <span className="thumb-credit">{nsnsSurvey.label} · {nsnsSurvey.credit}</span>}
        </>
      ) : (
        <div className="ph">{failed === key ? 'BRAK ZDJĘCIA' : 'POBIERANIE'}</div>
      )}
    </div>
  )
}
