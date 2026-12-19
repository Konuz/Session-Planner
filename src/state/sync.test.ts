import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore, type PlanItem } from './store'
import { startUserDataSync } from './sync'

const planItem = (id: string): PlanItem => ({
  key: `${id}-1`,
  objectIndex: 1,
  objectId: id,
  startMs: null,
  endMs: null,
  framing: { raDeg: null, decDeg: null, paDeg: 0 },
  filters: 'OSC',
  note: '',
})

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
})

const flush = () => new Promise((r) => setTimeout(r, 20))

describe('startUserDataSync', () => {
  beforeEach(() => {
    useStore.setState({ favoriteIds: [], plan: [] })
  })

  it('pobiera dane z serwera bez odbicia PUT i potem wysyła lokalne zmiany', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes({ email: 'a@b.pl', favoriteIds: ['M31'], plan: [planItem('M31')], updatedAt: '2026-12-19T14:00:00.000Z' }))
      .mockResolvedValue(jsonRes({ email: 'a@b.pl', favoriteIds: ['M31', 'M42'], plan: [planItem('M31')], updatedAt: '2026-12-19T14:01:00.000Z' }))

    const stop = startUserDataSync({ fetchImpl, debounceMs: 5 })
    await flush()

    expect(useStore.getState().favoriteIds).toEqual(['M31'])
    expect(useStore.getState().plan.map((p) => p.objectId)).toEqual(['M31'])
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    useStore.getState().toggleFavorite('M42')
    await flush()

    expect(fetchImpl).toHaveBeenCalledTimes(2)
    const [url, init] = fetchImpl.mock.calls[1]
    expect(url).toBe('/api/user-data')
    expect(init?.method).toBe('PUT')
    expect(JSON.parse(String(init?.body))).toEqual({ favoriteIds: ['M31', 'M42'], plan: [planItem('M31')] })
    stop()
  })

  it('wysyła istniejące dane lokalne, gdy serwer jest pusty dla tego e-maila', async () => {
    useStore.setState({ favoriteIds: ['NGC7000'], plan: [planItem('NGC7000')] })
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes({ email: 'a@b.pl', favoriteIds: [], plan: [], updatedAt: null }))
      .mockResolvedValueOnce(jsonRes({ email: 'a@b.pl', favoriteIds: ['NGC7000'], plan: [planItem('NGC7000')], updatedAt: '2026-12-19T14:02:00.000Z' }))

    const stop = startUserDataSync({ fetchImpl, debounceMs: 5 })
    await flush()

    expect(fetchImpl).toHaveBeenCalledTimes(2)
    const [, init] = fetchImpl.mock.calls[1]
    expect(init?.method).toBe('PUT')
    expect(JSON.parse(String(init?.body))).toEqual({ favoriteIds: ['NGC7000'], plan: [planItem('NGC7000')] })
    stop()
  })

  it('ignoruje 401 i odpowiedzi nie-JSON bez czyszczenia danych lokalnych', async () => {
    useStore.setState({ favoriteIds: ['M45'], plan: [] })
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonRes({ error: 'Brak' }, 401))

    const stop = startUserDataSync({ fetchImpl, debounceMs: 5 })
    await flush()
    useStore.getState().toggleFavorite('M51')
    await flush()

    expect(useStore.getState().favoriteIds).toEqual(['M45', 'M51'])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    stop()
  })
})
