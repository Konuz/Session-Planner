import { afterEach, expect, it, vi } from 'vitest'
import { SURVEYS } from './hips'
import { createHipsSkyLayer } from './hipsSkyGL'
import { fetchTile } from './hipsTiles'
import { DEG, type Mat3 } from './astro'
import { healpixFaceXY, nestIndex } from './healpix'
import { makeProjector } from './projection'
import { tileView, visibleTiles } from './hipsSky'

vi.mock('./hipsTiles', () => ({ fetchTile: vi.fn() }))

type Paint = [tile: string, weight: number]

// Rejestruje teksturę i udział koloru rzeczywiście przekazane do WebGL w każdym rysowaniu.
function recordDraws() {
  let texture: { tile?: string } | null = null
  let blending = false
  let blendSource = 1
  let alpha = 1
  const paints: Paint[] = []
  // Liczba rysowań warstwy (każde zaczyna się od `clear`) i tekstur w pamięci karty.
  const stats = { layerDraws: 0, textures: 0 }
  const gl = new Proxy({
    BLEND: 1, ONE: 1, CONSTANT_ALPHA: 32771,
    canvas: { width: 128, height: 128 },
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    isContextLost: () => false,
    enable: () => { blending = true },
    disable: () => { blending = false },
    blendFunc: (source: number) => { blendSource = source },
    blendColor: (_r: number, _g: number, _b: number, a: number) => { alpha = a },
    createTexture: () => { stats.textures++; return {} },
    deleteTexture: () => { stats.textures-- },
    bindTexture: (_target: number, t: typeof texture) => { texture = t },
    texImage2D: (...args: unknown[]) => { texture!.tile = (args.at(-1) as { tile: string }).tile },
    clear: () => { paints.length = 0; stats.layerDraws++ },
    drawElements: () => { paints.push([texture!.tile!, blending && blendSource === 32771 ? alpha : 1]) },
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => ({})) })
  return { gl: gl as unknown as WebGL2RenderingContext, paints, stats }
}

const order3 = ['3/63', '3/127', '3/191', '3/255']
const order4 = ['4/255', '4/511', '4/767', '4/1023']
const order2 = ['2/15', '2/31', '2/47', '2/63']
const weighted = (keys: string[], weight = 1): Paint[] => keys.map((key) => [key, weight])
const image = (tile: string) => new Blob([tile], { type: 'image/jpeg' })
const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

function setup(survey = SURVEYS.nsns) {
  let now = 1000
  const blocked = new Map<string, (blob: Blob) => void>()
  const waiting = new Map<string, Promise<Blob>>()
  const failed = new Set<string>()
  const { gl, paints, stats } = recordDraws()
  vi.mocked(fetchTile).mockImplementation(async (_survey, order, npix) => {
    const tile = `${order}/${npix}`
    if (failed.has(tile)) throw new Error('brak kafelka')
    return waiting.get(tile) ?? image(tile)
  })
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('createImageBitmap', async (blob: Blob) => ({ tile: await blob.text(), width: 1728, height: 1856, close() {} }))
  vi.stubGlobal('fetch', async () => ({ ok: true, headers: new Headers({ 'Content-Type': 'image/jpeg' }), blob: async () => image('Allsky') }))
  let nextFrame: FrameRequestCallback | undefined
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { nextFrame = callback; return 1 })
  vi.stubGlobal('cancelAnimationFrame', () => { nextFrame = undefined })
  const redraw = vi.fn()
  const layer = createHipsSkyLayer(gl, survey, redraw)
  const details = () => paints.filter(([tile]) => tile !== 'Allsky')
  const tick = (elapsed: number) => {
    const callback = nextFrame
    nextFrame = undefined
    now += elapsed
    callback?.(now)
    return details()
  }
  const animate = (elapsed: number) => {
    for (; elapsed > 50; elapsed -= 50) tick(50)
    return tick(elapsed)
  }
  const draw = (arcsecPerPx: number, elapsed = 0, width = 128, height = 128, eqToView: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]) => {
    now += elapsed
    layer.draw({
      eqToView, zen: [0, 0, 1],
      scale: 206264.806 / arcsecPerPx, width, height, cx: width / 2, cy: height / 2, dpr: 1, bright: 1, allowDecode: true,
    })
    return details()
  }

  return {
    layer, draw, redraw, tick, animate, stats,
    async show(arcsecPerPx: number) {
      draw(arcsecPerPx)
      await flush()
      tick(0)
      draw(arcsecPerPx)
      return animate(200)
    },
    hold(tile: string) { waiting.set(tile, new Promise<Blob>((resolve) => blocked.set(tile, resolve))) },
    release(tile: string) { blocked.get(tile)?.(image(tile)) },
    fail(tile: string) { failed.add(tile) },
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([['nsns', false], ['gaiaDr4Stars', true]] as const)('przegląd %s przy biegunie południowym: kafelki pobierane = %s', (id, expected) => {
  const sky = setup(SURVEYS[id])
  const calls = vi.mocked(fetchTile).mockClear().mock.calls
  try {
    // Widok obrócony o 180° wokół osi x: środek na δ = −90°, zenit tamże.
    sky.layer.draw({
      eqToView: [1, 0, 0, 0, -1, 0, 0, 0, -1], zen: [0, 0, -1],
      scale: 206264.806 / 50, width: 128, height: 128, cx: 64, cy: 64, dpr: 1, bright: 1, allowDecode: true,
    })
    expect(calls.length > 0).toBe(expected)
  } finally {
    sky.layer.dispose()
  }
})

it('po zmianie proporcji mapy pobiera nowe brzegi i pomija kafelki daleko za krótszym bokiem', async () => {
  const sky = setup()
  const calls = vi.mocked(fetchTile).mockClear().mock.calls
  try {
    for (const [width, height] of [[1920, 320], [320, 1920]]) {
      const view = { azDeg: 100, altDeg: 35, fovDeg: 2 }
      const proj = makeProjector([1, 0, 0, 0, 1, 0, 0, 0, 1], view, width / 2, height / 2, Math.min(width, height) / 2)
      const pixelTile = (x: number, y: number) => {
        const [a, b, c] = proj.unprojectHor(x, y)
        return nestIndex(5, ...healpixFaceXY(5, Math.atan2(b, a) / DEG, Math.asin(c) / DEG))
      }
      const start = calls.length
      for (let i = 0; i < 15; i++) {
        sky.draw(206264.806 / proj.scale, 0, width, height, proj.eqToView)
        await flush()
      }
      const requested = new Set(calls.filter(([, order]) => order === 5).map(([, , npix]) => npix))
      for (const x of [0, width / 2, width]) {
        for (const y of [0, height / 2, height]) expect(requested.has(pixelTile(x, y))).toBe(true)
      }
      const outside = width > height ? pixelTile(width / 2, height / 2 + 900) : pixelTile(width / 2 + 900, height / 2)
      expect(calls.slice(start).some(([, order, npix]) => order === 5 && npix === outside)).toBe(false)
    }
  } finally {
    sky.layer.dispose()
  }
})

it('przybliżanie zachowuje poprzednie kafelki i wyostrza widoczne pole jednocześnie', async () => {
  const sky = setup()
  try {
    expect(await sky.show(80)).toEqual(weighted(order3))
    sky.hold('4/1023')
    sky.draw(50)
    await flush()
    expect(sky.draw(50, 300)).toEqual(weighted(order3))

    sky.release('4/1023')
    await flush()
    sky.draw(50)
    sky.redraw.mockClear()
    expect(sky.animate(100)).toEqual([...weighted(order3), ...weighted(order4, 0.5)])
    expect(sky.redraw).not.toHaveBeenCalled()
    expect(sky.animate(100)).toEqual(weighted(order4))
  } finally {
    sky.release('4/1023')
    await flush()
    sky.layer.dispose()
  }
})

it('NSNS OHS zachowuje rząd 5 do chwili gotowości rzędu 6 i wraca do zapisanych kafelków przy oddalaniu', async () => {
  const sky = setup(SURVEYS.nsnsOhs)
  const order5 = ['5/1023', '5/2047', '5/3071', '5/4095']
  const order6 = ['6/4095', '6/8191', '6/12287', '6/16383']
  try {
    expect(await sky.show(16)).toEqual(weighted(order5))
    sky.hold(order6[0])
    sky.draw(10)
    await flush()
    expect(sky.draw(10)).toEqual(weighted(order5))
    sky.release(order6[0])
    await flush()
    sky.draw(10)
    expect(sky.animate(200)).toEqual(weighted(order6))
    vi.mocked(fetchTile).mockClear()
    sky.draw(16)
    expect(sky.animate(200)).toEqual(weighted(order5))
    expect(vi.mocked(fetchTile)).not.toHaveBeenCalled()
  } finally {
    sky.release(order6[0])
    await flush()
    sky.layer.dispose()
  }
})

it('przy oddalaniu używa starszego poziomu w miejscu kafelka, którego nie udało się pobrać', async () => {
  const sky = setup()
  try {
    expect(await sky.show(50)).toEqual(weighted(order4))
    sky.fail('2/63')
    sky.draw(120)
    await flush()
    sky.draw(120)
    const ready = order2.slice(0, 3)
    expect(sky.animate(100)).toEqual([...weighted(order4), ...weighted(ready, 0.5)])
    const settled = sky.animate(100)
    expect(settled).toContainEqual(['4/1023', 1])
    expect(settled.filter(([tile]) => tile.startsWith('2/'))).toEqual(weighted(ready))
  } finally {
    sky.layer.dispose()
  }
})

it('podczas szybkiej zmiany skali czeka na kafelki aktualnego pola', async () => {
  const sky = setup()
  try {
    await sky.show(80)
    sky.hold('4/1023')
    sky.hold('2/63')
    sky.draw(50)
    await flush()
    sky.draw(120)
    sky.release('4/1023')
    await flush()
    expect(sky.draw(120, 300)).toEqual(weighted(order3))

    sky.release('2/63')
    await flush()
    sky.draw(120)
    expect(sky.animate(100)).toEqual([...weighted(order3), ...weighted(order2, 0.5)])
    expect(sky.animate(100)).toEqual(weighted(order2))
  } finally {
    sky.release('4/1023')
    sky.release('2/63')
    await flush()
    sky.layer.dispose()
  }
})

it('zachowuje klatki pośrednie po zacięciu przeglądarki', async () => {
  const sky = setup()
  try {
    await sky.show(80)
    sky.draw(50)
    await flush()
    sky.draw(50)
    const next = sky.tick(350)
    expect(next).toContainEqual(['3/63', 1])
    const newTile = next.find(([tile]) => tile === '4/255')!
    expect(newTile[1]).toBeGreaterThan(0)
    expect(newTile[1]).toBeLessThan(1)
    expect(sky.animate(200)).toEqual(weighted(order4))
  } finally {
    sky.layer.dispose()
  }
})

it('po zatrzymaniu mapy zmienia poziom z przygotowanych tekstur bez ponownego pobierania', async () => {
  const sky = setup()
  try {
    expect(await sky.show(80)).toEqual(weighted(order3))
    sky.draw(80, 400)
    for (let i = 0; i < 5; i++) {
      await flush()
      sky.tick(16)
    }
    expect(sky.draw(80)).toEqual(weighted(order3))

    vi.mocked(fetchTile).mockClear()
    sky.draw(50)
    expect(sky.animate(100)).toEqual([...weighted(order3), ...weighted(order4, 0.5)])
    expect(fetchTile).not.toHaveBeenCalled()
  } finally {
    await flush()
    sky.layer.dispose()
  }
})

it('Gaia: po oddaleniu z rzędu 8 rysuje te same kafelki zapasowe bez wyliczania całego pola', async () => {
  const sky = setup(SURVEYS.gaiaDr4Stars)
  try {
    const deep = await sky.show(2)
    expect(deep.length).toBeGreaterThan(0)
    expect(deep.every(([tile]) => tile.startsWith('8/'))).toBe(true)
    // Oddalenie do pola ok. 96° × 60° i przesuwanie, zanim dotrze którykolwiek kafelek nowego rzędu: pod spodem zostaje
    // rząd 8. Oczekiwane kafelki liczone jak dotąd: z pełnej listy pola, w jej kolejności.
    const loaded = new Set(deep.map(([tile]) => Number(tile.slice(2))))
    const views = [0, 2].map((i): Mat3 => {
      const tilt = i * 0.5 * DEG
      return [1, 0, 0, 0, Math.cos(tilt), -Math.sin(tilt), 0, Math.sin(tilt), Math.cos(tilt)]
    })
    const expected = views.map((eqToView) => {
      const scale = 206264.806 / 216
      const pixels = visibleTiles(8, tileView({ eqToView, scale, width: 1600, height: 1000, cx: 800, cy: 500 }), [0, 0, 1], -91, 'galactic')
      return weighted(pixels.filter((p) => loaded.has(p)).map((p) => `8/${p}`))
    })
    const start = Date.now()
    const drawn = views.map((eqToView) => sky.draw(216, 16, 1600, 1000, eqToView))
    const elapsed = Date.now() - start
    expect(drawn).toEqual(expected)
    expect(elapsed).toBeLessThan(150)
  } finally {
    await flush()
    sky.layer.dispose()
  }
}, 60_000)

it('podczas ruchu mapy rysuje warstwę najwyżej raz na klatkę, także przy przenikaniu i nowym kafelku', async () => {
  const sky = setup()
  try {
    await sky.show(80)
    sky.hold('4/1023')
    sky.draw(50)
    await flush()
    // Kopuła przesuwa mapę: w każdej klatce przeglądarki rysuje warstwę po jej własnej klatce.
    const frame = () => {
      const before = sky.stats.layerDraws
      sky.tick(16)
      sky.draw(50, 1)
      return sky.stats.layerDraws - before
    }
    for (let i = 0; i < 3; i++) frame()
    // Ostatni kafelek dociera w trakcie ruchu i zaczyna przenikanie.
    sky.release('4/1023')
    await flush()
    expect(Array.from({ length: 16 }, frame)).toEqual(Array(16).fill(1))
    // Po zatrzymaniu przenikanie kończy się własnymi klatkami warstwy.
    expect(sky.animate(200)).toEqual(weighted(order4))
  } finally {
    sky.release('4/1023')
    await flush()
    sky.layer.dispose()
  }
})

it('kafelki rzędu 1 przygotowane przy pełnej kopule zostają w pamięci karty po zbliżeniach', async () => {
  const sky = setup()
  const calls = vi.mocked(fetchTile).mockClear().mock.calls
  const loadAll = async () => {
    for (let i = 0; i < 12; i++) {
      await flush()
      sky.tick(16)
    }
  }
  try {
    // Pełna kopuła: podkład, a po chwili spokoju kafelki rzędu 1 na wypadek zbliżenia.
    sky.draw(1000, 0, 1600, 1000)
    await flush()
    sky.tick(0)
    sky.draw(1000, 300, 1600, 1000)
    await loadAll()
    await loadAll()
    const order1 = calls.filter(([, order]) => order === 1).length
    expect(order1).toBeGreaterThan(0)

    // Zbliżenie i przesuwanie po wielu polach rzędu 5: więcej tekstur niż mieści pula.
    for (let i = 0; i < 8; i++) {
      const tilt = i * 8 * DEG
      sky.draw(16, 16, 1600, 1000, [1, 0, 0, 0, Math.cos(tilt), -Math.sin(tilt), 0, Math.sin(tilt), Math.cos(tilt)])
      await loadAll()
    }
    expect(calls.filter(([, order]) => order === 5).length).toBeGreaterThan(112)
    // Pula szczegółów bez zmian; ponad nią tylko kafelki rzędu 1 i podkład.
    expect(sky.stats.textures).toBeLessThanOrEqual(112 + order1 + 1)

    // Oddalenie: przenikanie do podkładu, potem chwila spokoju, po której wraca wstępne pobieranie rzędu 1.
    sky.draw(1000, 300, 1600, 1000)
    await loadAll()
    sky.draw(1000, 300, 1600, 1000)
    await loadAll()
    const again = calls.filter(([, order]) => order === 1).map(([, , npix]) => npix)
    expect(again).toHaveLength(order1)
    expect(new Set(again).size).toBe(order1)
  } finally {
    await flush()
    sky.layer.dispose()
  }
}, 60_000)
