import { expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAppServer } from '../../server/index.ts'

async function withServer(run: (base: string) => Promise<void>) {
  const distDir = await mkdtemp(join(tmpdir(), 'tracker-userdata-dist-'))
  const dataDir = await mkdtemp(join(tmpdir(), 'tracker-userdata-'))
  const server = createAppServer({ distDir, env: { USER_DATA_DIR: dataDir } })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('listen')
  try {
    await run(`http://127.0.0.1:${address.port}`)
  } finally {
    await new Promise<void>((r, reject) => server.close((e) => e ? reject(e) : r()))
    await rm(distDir, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
}

const samplePlan = [
  { key: '1-1', objectIndex: 1, objectId: 'M31', startMs: null, endMs: null, framing: { raDeg: null, decDeg: null, paDeg: 0 }, filters: 'OSC', note: 'test' },
]

it('wymaga zalogowanego adresu e-mail z Cloudflare Access i izoluje dane użytkowników', async () => {
  await withServer(async (base) => {
    const anon = await fetch(`${base}/api/user-data`)
    expect(anon.status).toBe(401)

    const aliceHeaders = { 'Cf-Access-Authenticated-User-Email': 'Alice@Example.com' }
    const bobHeaders = { 'Cf-Access-Authenticated-User-Email': 'bob@example.com' }

    const empty = await (await fetch(`${base}/api/user-data`, { headers: aliceHeaders })).json() as Record<string, unknown>
    expect(empty.email).toBe('alice@example.com')
    expect(empty.favoriteIds).toEqual([])
    expect(empty.plan).toEqual([])
    expect(empty.updatedAt).toBeNull()

    const saveAlice = await fetch(`${base}/api/user-data`, {
      method: 'PUT',
      headers: { ...aliceHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ favoriteIds: ['M31', 'M42', 'M31'], plan: samplePlan }),
    })
    expect(saveAlice.status).toBe(200)
    const savedAlice = await saveAlice.json() as { email: string; favoriteIds: string[]; plan: unknown[]; updatedAt: string | null }
    expect(savedAlice.favoriteIds).toEqual(['M31', 'M42'])
    expect(savedAlice.plan).toEqual(samplePlan)
    expect(typeof savedAlice.updatedAt).toBe('string')

    // Wielkość liter w e-mailu nie tworzy osobnego pliku.
    const reloadAlice = await (await fetch(`${base}/api/user-data`, {
      headers: { 'Cf-Access-Authenticated-User-Email': 'alice@example.com' },
    })).json() as { favoriteIds: string[]; plan: unknown[] }
    expect(reloadAlice.favoriteIds).toEqual(['M31', 'M42'])
    expect(reloadAlice.plan).toEqual(samplePlan)

    // Inny użytkownik widzi wyłącznie swoje dane.
    const bob = await (await fetch(`${base}/api/user-data`, { headers: bobHeaders })).json() as { favoriteIds: string[]; plan: unknown[] }
    expect(bob.favoriteIds).toEqual([])
    expect(bob.plan).toEqual([])
  })
})

it('waliduje metodę, pochodzenie Origin, format i rozmiar żądania', async () => {
  await withServer(async (base) => {
    const headers = { 'Cf-Access-Authenticated-User-Email': 'user@example.com' }

    const del = await fetch(`${base}/api/user-data`, { method: 'DELETE', headers })
    expect(del.status).toBe(405)
    expect(del.headers.get('allow')).toBe('GET, PUT')

    const crossOrigin = await fetch(`${base}/api/user-data`, {
      method: 'PUT',
      headers: { ...headers, Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ favoriteIds: [], plan: [] }),
    })
    expect(crossOrigin.status).toBe(403)

    const badJson = await fetch(`${base}/api/user-data`, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{invalid',
    })
    expect(badJson.status).toBe(400)

    const badShape = await fetch(`${base}/api/user-data`, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ favoriteIds: 'M31', plan: [] }),
    })
    expect(badShape.status).toBe(400)

    const tooLarge = await fetch(`${base}/api/user-data`, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ favoriteIds: ['x'.repeat(1024 * 1024 + 10)], plan: [] }),
    })
    expect(tooLarge.status).toBe(413)
  })
})
