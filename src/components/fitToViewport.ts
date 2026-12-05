import { useLayoutEffect, type RefObject } from 'react'

/** Odstęp listy od krawędzi okna lub przewijanego panelu (px). */
const MARGIN = 8

/** Poziome granice, w których lista nie wywoła przewijania: okno i każdy przodek, który przycina lub przewija treść. */
function horizontalBounds(el: HTMLElement): [number, number] {
  let lo = MARGIN
  let hi = document.documentElement.clientWidth - MARGIN
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    if (getComputedStyle(node).overflowX === 'visible') continue
    const rect = node.getBoundingClientRect()
    lo = Math.max(lo, rect.left + node.clientLeft + MARGIN)
    hi = Math.min(hi, rect.left + node.clientLeft + node.clientWidth - MARGIN)
  }
  return [lo, hi]
}

/**
 * Przesuwa otwartą listę rozwijaną w poziomie, żeby mieściła się w szerokości okna i panelu, w którym leży
 * (telefon: przycisk blisko krawędzi wypychał listę poza ekran i dawał poziomy pasek przewijania). Używa
 * właściwości `translate`, więc nie koliduje z animacją `transform` przy otwieraniu.
 */
export function useFitToViewport(ref: RefObject<HTMLElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!open || !el) return
    const fit = () => {
      el.style.translate = ''
      // Szerokość bez skali z animacji otwierania (skala wokół środka).
      const rect = el.getBoundingClientRect()
      const width = el.offsetWidth
      const left = rect.left + (rect.width - width) / 2
      const [lo, hi] = horizontalBounds(el)
      const shift = left + width > hi ? hi - left - width : left < lo ? lo - left : 0
      if (shift) el.style.translate = `${Math.round(Math.max(shift, lo - left))}px 0`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [ref, open])
}
