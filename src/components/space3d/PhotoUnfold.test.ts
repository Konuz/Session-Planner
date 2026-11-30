import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { NO_DISTANCE } from '../../lib/distance'
import type { PhotoProject } from '../../lib/photo'
import type { PhotoSession } from './photoSession'
import { PhotoUnfold } from './PhotoUnfold'
import { ObjectPanel } from './SelectedObjectCard'

vi.mock('../../state/data', () => ({ useCatalog: () => ({ catalog: null, error: null }) }))
vi.mock('../Thumb', () => ({ Thumb: () => null }))

const project: PhotoProject = {
  version: 3, id: 'galaxies', name: 'Galaktyki', image: 'galaxies.jpg', width: 1600, height: 900, createdAt: 0, stars: null,
  cuts: [
    { ...NO_DISTANCE, id: 'M 81', type: 'G', raDeg: 148.888, decDeg: 69.065, x: 400, y: 300, radius: 70, enabled: true, distLy: 12e6, distanceOrigin: 'user' },
    { ...NO_DISTANCE, id: 'M 82', type: 'G', raDeg: 148.97, decDeg: 69.68, x: 1100, y: 600, radius: 40, enabled: true, distLy: 11.4e6, distanceOrigin: 'user' },
    { ...NO_DISTANCE, id: 'PGC 28757', type: 'G', raDeg: 149.2, decDeg: 69.3, x: 900, y: 200, radius: 9, enabled: true, distLy: 410e6, distanceOrigin: 'user' },
    { ...NO_DISTANCE, id: 'bez odległości', type: 'G', raDeg: 149, decDeg: 69, x: 800, y: 450, radius: 20, enabled: true, distanceOrigin: 'user' },
  ],
  astrometry: { raDeg: 149, decDeg: 69, rmsPx: 1, matches: 20, edgeMatches: 5, edgeRmsPx: 1, totalMs: 1, wcs: null },
}
function render(overrides: Partial<PhotoSession> = {}, visible = true) {
  const session: PhotoSession = {
    project, activeId: null, busy: false, editing: false, restoring: false, error: '', saveError: '', ready: true,
    change: vi.fn(), updateCut: vi.fn(), upload: vi.fn(), cancelUpload: vi.fn(), clearError: vi.fn(), retrySave: vi.fn(), setEditing: vi.fn(), setActiveId: vi.fn(),
    getCurrentProject: () => project, retryCatalogObjects: vi.fn(), catalogSearch: null,
    ...overrides,
  }
  return renderToStaticMarkup(createElement(PhotoUnfold, { session, visible }))
}

it('pokazuje licznik obiektów i zakres odległości, bez linku poza 3D, planów i okna zdjęcia', () => {
  const html = render()
  expect(html).toContain('OBIEKTY ZDJĘCIA')
  expect(html).toContain('3 obiektów w przestrzeni')
  expect(html).toContain('≈ 11–410 mln lś')
  expect(html).not.toContain('poza 3D')
  expect(html).not.toContain('Główny plan')
  expect(html).not.toContain('Z Ziemi')
})

it('wybrany obiekt ma odległość i ikonę przybliżenia bez przycisków Przybliż i Źródło odległości', () => {
  const html = render({ activeId: 'PGC 28757' })
  expect(html).toContain('aria-label="Wybrany obiekt"')
  expect(html).toContain('≈ 410 mln lś')
  expect(html).toContain('aria-label="Przybliż obiekt"')
  expect(html).not.toContain('>Przybliż<')
  expect(html).not.toContain('Źródło odległości')
})

it('ma przycisk zwijania okna, domyślnie rozwiniętego', () => {
  const html = render({ activeId: 'M 81' })
  expect(html).toContain('aria-expanded="true"')
  expect(html).toContain('aria-label="Zwiń okno obiektów zdjęcia"')
  expect(html).toContain('aria-label="Obiekty zdjęcia według odległości"')
})

it('znika w edycji wycinków, poza skalą i bez projektu', () => {
  expect(render({ editing: true })).toBe('')
  expect(render({}, false)).toBe('')
  expect(render({ project: null })).toBe('')
})

it('bez obiektów z odległością prowadzi do edytora wycinków', () => {
  const html = render({ project: { ...project, cuts: project.cuts.slice(3) } })
  expect(html).toContain('0 obiektów w przestrzeni')
  expect(html).toContain('Włącz wycinki z ustaloną odległością')
})

it('okno obiektu bez zdjęcia ma te same pola co wybrany wycinek i opis z Wikipedii', () => {
  const object = { id: 'NGC 2024', distLy: 1300, distUncLy: null, distInfo: null, wikiPl: 'Mgławica Płomień', wikiEn: '', namesEn: [] } as unknown as Parameters<typeof ObjectPanel>[0]['object']
  const html = renderToStaticMarkup(createElement(ObjectPanel, { object, onZoom: vi.fn(), onClose: vi.fn() }))
  expect(html).toContain('WYBRANY OBIEKT')
  expect(html).toContain('aria-label="Przybliż obiekt"')
  expect(html).toContain('<strong>NGC 2024</strong>')
  expect(html).toContain('≈ 1300 lś')
  expect(html).toContain('Pobieranie opisu z Wikipedii…')
  expect(html).toContain('aria-label="Zamknij okno obiektu"')
})
