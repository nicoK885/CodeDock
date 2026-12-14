import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

test('public local origin serves the exact build, including all fonts, WASM and license notices', async ({ request }) => {
  const entries: { path: string; integrity: string }[] = JSON.parse(
    await readFile('dist/.codedock-release.json', 'utf8'),
  )
  for (const entry of entries) {
    const response = await request.get(entry.path === '/index.html' ? '/' : entry.path)
    expect(response.status(), entry.path).toBe(200)
    const digest = createHash('sha256').update(await response.body()).digest('base64')
    expect('sha256-' + digest, entry.path).toBe(entry.integrity)
  }
})