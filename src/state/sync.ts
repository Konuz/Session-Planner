import { useEffect } from 'react'
import { sanitizeField } from '../lib/fieldTarget'
import { useStore, type PlanItem } from './store'

interface SyncResponse {
  email?: string
  favoriteIds?: unknown
  plan?: unknown
  updatedAt?: string | null
}

const ENDPOINT = '/api/user-data'
const DEFAULT_DEBOUNCE_MS = 600

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function sanitizeFavoriteIds(raw: unknown): string[] {
  return Array.isArray(raw) ? Array.from(new Set(raw.filter((id): id is string => typeof id === 'string' && id.length > 0))) : []
}

function sanitizePlan(raw: unknown): PlanItem[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((item): item is PlanItem => (
    isRecord(item)
    && typeof item.objectId === 'string'
    && item.objectId.length > 0
    && isRecord(item.framing)
    && (!item.field || sanitizeField(item.field) !== null)
  ))
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') ?? ''
  return ct.toLowerCase().includes('application/json')
}

export function startUserDataSync({ fetchImpl = fetch, debounceMs = DEFAULT_DEBOUNCE_MS }: { fetchImpl?: typeof fetch; debounceMs?: number } = {}): () => void {
  let stopped = false
  let ready = false
  let applyingRemote = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const initial = useStore.getState()
  const initialFavs = initial.favoriteIds
  const initialPlan = initial.plan

  const push = async () => {
    if (stopped) return
    const { favoriteIds, plan } = useStore.getState()
    try {
      await fetchImpl(ENDPOINT, {
        method: 'PUT',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ favoriteIds, plan }),
      })
    } catch {
      // Brak sieci lub wygasła sesja Access: lokalny stan zostaje w localStorage.
    }
  }

  const schedulePush = () => {
    if (stopped || !ready || applyingRemote) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void push()
    }, debounceMs)
  }

  const unsubscribe = useStore.subscribe((state, prev) => {
    if (state.favoriteIds !== prev.favoriteIds || state.plan !== prev.plan) {
      schedulePush()
    }
  })

  ;(async () => {
    let res: Response
    try {
      res = await fetchImpl(ENDPOINT, { credentials: 'same-origin', cache: 'no-store' })
    } catch {
      return
    }
    if (stopped || res.redirected || !res.ok || !isJsonResponse(res)) return
    let data: SyncResponse
    try {
      data = await res.json() as SyncResponse
    } catch {
      return
    }
    if (stopped) return

    const current = useStore.getState()
    const editedDuringLoad = current.favoriteIds !== initialFavs || current.plan !== initialPlan
    const hasRemote = typeof data.updatedAt === 'string' && data.updatedAt.length > 0

    if (hasRemote && !editedDuringLoad) {
      applyingRemote = true
      useStore.setState({
        favoriteIds: sanitizeFavoriteIds(data.favoriteIds),
        plan: sanitizePlan(data.plan),
      })
      applyingRemote = false
      ready = true
      return
    }

    ready = true
    if (editedDuringLoad || (!hasRemote && (current.favoriteIds.length > 0 || current.plan.length > 0))) {
      void push()
    }
  })()

  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
    unsubscribe()
  }
}

export function useUserDataSync(): void {
  useEffect(() => startUserDataSync(), [])
}
