import { createHash, createPublicKey, verify, type JsonWebKey } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type UserDataEnv = {
  USER_DATA_DIR?: string
  CF_ACCESS_TEAM_DOMAIN?: string
  CF_ACCESS_AUD?: string
}

export interface UserDataRecord {
  favoriteIds: string[]
  plan: unknown[]
  updatedAt: string | null
}

const defaultDir = fileURLToPath(new URL('../scripts/.cache/user-data', import.meta.url))
const maxBodyBytes = 1024 * 1024
const jwksTtlMs = 60 * 60 * 1000
const jwksCache = new Map<string, { fetchedAt: number; keys: Map<string, JsonWebKey> }>()
const writeQueues = new Map<string, Promise<void>>()

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  if (!email || email.length > 320 || /\s|[\x00-\x1f\x7f]/.test(email)) return null
  const at = email.indexOf('@')
  if (at <= 0 || at === email.length - 1 || email.indexOf('@', at + 1) !== -1) return null
  return email
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  return Buffer.from(padded, 'base64')
}

async function getJwksKeys(teamDomain: string, fetchImpl: typeof fetch): Promise<Map<string, JsonWebKey>> {
  const now = Date.now()
  const cached = jwksCache.get(teamDomain)
  if (cached && now - cached.fetchedAt < jwksTtlMs) return cached.keys
  const res = await fetchImpl(`https://${teamDomain}/cdn-cgi/access/certs`)
  if (!res.ok) throw new Error(`JWKS HTTP ${res.status}`)
  const data = await res.json() as { keys?: (JsonWebKey & { kid?: string })[] }
  const keys = new Map<string, JsonWebKey>()
  for (const key of data.keys ?? []) {
    if (typeof key.kid === 'string') keys.set(key.kid, key)
  }
  jwksCache.set(teamDomain, { fetchedAt: now, keys })
  return keys
}

async function verifyAccessJwt(token: string, teamDomain: string, aud: string, fetchImpl: typeof fetch): Promise<string | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  let header: Record<string, unknown>
  let payload: Record<string, unknown>
  let signature: Buffer
  try {
    header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8')) as Record<string, unknown>
    payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8')) as Record<string, unknown>
    signature = decodeBase64Url(parts[2])
  } catch {
    return null
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null
  const keys = await getJwksKeys(teamDomain, fetchImpl)
  let jwk = keys.get(header.kid)
  if (!jwk) {
    jwksCache.delete(teamDomain)
    jwk = (await getJwksKeys(teamDomain, fetchImpl)).get(header.kid)
  }
  if (!jwk) return null
  const publicKey = createPublicKey({ key: jwk, format: 'jwk' })
  const signed = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8')
  if (!verify('RSA-SHA256', signed, publicKey, signature)) return null
  const nowSec = Math.floor(Date.now() / 1000)
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 60) return null
  const expectedIssuer = `https://${teamDomain}`
  if (typeof payload.iss !== 'string' || payload.iss.replace(/\/+$/, '') !== expectedIssuer) return null
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
  if (!audiences.includes(aud)) return null
  return normalizeEmail(payload.email)
}

async function resolveUserEmail(req: IncomingMessage, env: UserDataEnv, fetchImpl: typeof fetch): Promise<{ email: string | null; status: 401 | 503 }> {
  const teamDomain = env.CF_ACCESS_TEAM_DOMAIN?.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')
  const aud = env.CF_ACCESS_AUD?.trim()
  if (teamDomain && aud) {
    const jwt = req.headers['cf-access-jwt-assertion']
    if (typeof jwt !== 'string' || !jwt.trim()) return { email: null, status: 401 }
    try {
      const email = await verifyAccessJwt(jwt.trim(), teamDomain, aud, fetchImpl)
      return { email, status: 401 }
    } catch {
      return { email: null, status: 503 }
    }
  }
  const emailHeader = req.headers['cf-access-authenticated-user-email']
  return { email: normalizeEmail(Array.isArray(emailHeader) ? emailHeader[0] : emailHeader), status: 401 }
}

function fileForEmail(dir: string, email: string): string {
  const hash = createHash('sha256').update(email).digest('hex')
  return join(dir, `${hash}.json`)
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer | 413 | null> {
  return new Promise((resolveBody) => {
    const chunks: Buffer[] = []
    let size = 0
    const finish = (result: Buffer | 413 | null) => {
      req.off('data', onData)
      req.off('end', onEnd)
      req.off('close', onClose)
      req.off('error', onClose)
      if (result === 413) req.pause()
      resolveBody(result)
    }
    const onData = (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) { finish(413); return }
      chunks.push(chunk)
    }
    const onEnd = () => finish(Buffer.concat(chunks, size))
    const onClose = () => finish(null)
    req.once('end', onEnd)
    req.once('close', onClose)
    req.once('error', onClose)
    req.on('data', onData)
  })
}

function isValidField(v: unknown): boolean {
  if (!isRecord(v)) return false
  return typeof v.raDeg === 'number' && Number.isFinite(v.raDeg) && typeof v.decDeg === 'number' && Number.isFinite(v.decDeg)
}

function sanitizePayload(raw: unknown): { favoriteIds: string[]; plan: unknown[] } | null {
  if (!isRecord(raw)) return null
  if (!Array.isArray(raw.favoriteIds) || !Array.isArray(raw.plan)) return null
  const favoriteIds = Array.from(new Set(raw.favoriteIds.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200)))
  const plan = raw.plan.filter((item) => (
    isRecord(item)
    && typeof item.objectId === 'string'
    && item.objectId.length > 0
    && isRecord(item.framing)
    && (!item.field || isValidField(item.field))
  ))
  return { favoriteIds, plan }
}

async function readUserData(file: string): Promise<UserDataRecord> {
  try {
    const raw = await readFile(file, 'utf8')
    const parsed = JSON.parse(raw) as unknown
    const clean = sanitizePayload(parsed)
    const updatedAt = isRecord(parsed) && typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null
    if (!clean) return { favoriteIds: [], plan: [], updatedAt: null }
    return { ...clean, updatedAt }
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') {
      return { favoriteIds: [], plan: [], updatedAt: null }
    }
    throw err
  }
}

async function writeUserData(dir: string, file: string, record: UserDataRecord): Promise<void> {
  await mkdir(dir, { recursive: true })
  const tmp = `${file}.tmp.${process.pid}.${Math.random().toString(36).slice(2)}`
  try {
    await writeFile(tmp, JSON.stringify(record), 'utf8')
    await rename(tmp, file)
  } catch (err) {
    await unlink(tmp).catch(() => {})
    throw err
  }
}

function enqueueWrite(key: string, task: () => Promise<void>): Promise<void> {
  const prev = writeQueues.get(key) ?? Promise.resolve()
  const next = prev.catch(() => {}).then(task)
  writeQueues.set(key, next)
  return next.finally(() => {
    if (writeQueues.get(key) === next) writeQueues.delete(key)
  })
}

export async function userDataApi(req: IncomingMessage, res: ServerResponse, env: UserDataEnv = process.env as UserDataEnv, fetchImpl: typeof fetch = fetch): Promise<void> {
  const json = (status: number, value: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(value))
  }
  if (req.method !== 'GET' && req.method !== 'PUT') {
    res.setHeader('Allow', 'GET, PUT')
    json(405, { error: 'Wymagane zapytanie GET lub PUT.' })
    return
  }
  if (req.method === 'PUT' && req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
    json(403, { error: 'Żądanie musi pochodzić z tej aplikacji.' })
    return
  }
  const auth = await resolveUserEmail(req, env, fetchImpl)
  if (!auth.email) {
    json(auth.status, { error: auth.status === 503 ? 'Nie można zweryfikować sesji Cloudflare Access.' : 'Brak zalogowanego użytkownika.' })
    return
  }
  const dir = resolve(env.USER_DATA_DIR || defaultDir)
  const file = fileForEmail(dir, auth.email)

  if (req.method === 'GET') {
    const data = await readUserData(file)
    json(200, { email: auth.email, ...data })
    return
  }

  const body = await readBody(req, maxBodyBytes)
  if (body === 413) { json(413, { error: 'Dane przekraczają limit 1 MB.' }); return }
  if (!body) { json(400, { error: 'Niekompletne żądanie.' }); return }
  let parsed: unknown
  try {
    parsed = JSON.parse(body.toString('utf8'))
  } catch {
    json(400, { error: 'Nieprawidłowy JSON.' })
    return
  }
  const clean = sanitizePayload(parsed)
  if (!clean) {
    json(400, { error: 'Nieprawidłowy format danych (wymagane tablice favoriteIds i plan).' })
    return
  }
  const record: UserDataRecord = { ...clean, updatedAt: new Date().toISOString() }
  await enqueueWrite(file, () => writeUserData(dir, file, record))
  json(200, { email: auth.email, ...record })
}
