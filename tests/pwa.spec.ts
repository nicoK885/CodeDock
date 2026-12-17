import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { execFile, spawn } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { createServer, request as httpGet } from 'node:http'
import type { AddressInfo } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import type { SavedCode } from '../src/types'

const root = fileURLToPath(new URL('../', import.meta.url))
const fixture = join(root, 'tests/scanner-fixtures/url.png')
const ready = (page: Page) =>
  expect(page.locator('.device-status small').first()).toHaveText('Offline bereit', { timeout: 15_000 })
const execute = promisify(execFile)

async function storedRecords(page: Page): Promise<SavedCode[]> {
  return page.evaluate(
    () =>
      new Promise<SavedCode[]>((resolve, reject) => {
        const db = indexedDB.open('codedock-collection', 1)
        db.onerror = () => reject(db.error)
        db.onsuccess = () => {
          const read = db.result.transaction('codes').objectStore('codes').getAll()
          read.onsuccess = () => {
            db.result.close()
            resolve(read.result)
          }
          read.onerror = () => {
            db.result.close()
            reject(read.error)
          }
        }
      }),
  )
}

async function testServer(cwd: string) {
  const processHandle = spawn(process.execPath, ['scripts/serve.mjs'], {
    cwd,
    env: { ...process.env, CODEDOCK_PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  const exit = once(processHandle, 'exit')
  const [line] = await Promise.race([
    once(processHandle.stdout, 'data'),
    exit.then(() => {
      throw new Error('Der isolierte Testserver ist nicht gestartet.')
    }),
  ])
  const origin = /http:\/\/127\.0\.0\.1:\d+/.exec(String(line))?.[0]
  if (!origin) throw new Error('Adresse des Testservers fehlt.')
  return {
    origin,
    async stop() {
      if (processHandle.exitCode === null && processHandle.signalCode === null) processHandle.kill()
      await exit
    },
  }
}
function monitor(context: BrowserContext, origin: string, allowed: Set<string>) {
  const unexpected = new Set<string>()
  context.on('request', (request) => {
    const url = new URL(request.url())
    if (
      url.protocol.startsWith('http') &&
      (url.origin !== origin || url.search || !allowed.has(url.pathname))
    )
      unexpected.add(url.origin + url.pathname)
  })
  return unexpected
}

for (const browserName of ['chromium', 'webkit'] as const) {
  test(
    browserName +
      ' opens the cached home-screen URL cold and generates and scans with its server stopped',
    async ({ playwright }) => {
      const temp = resolve(tmpdir())
      const profile = await mkdtemp(join(temp, 'cdock-'))
      if (dirname(profile) !== temp || !basename(profile).startsWith('cdock-'))
        throw new Error('Invalid test profile')
      const browser = playwright[browserName]
      const viewport =
        browserName === 'webkit' ? { width: 390, height: 844 } : { width: 1280, height: 800 }
      const launch = () => browser.launchPersistentContext(profile, { viewport })
      let context = await launch()
      const server = await testServer(root)
      const entries: { path: string; integrity: string }[] = JSON.parse(
        await readFile(join(root, 'dist/.codedock-release.json'), 'utf8'),
      )
      const allowed = new Set(['/', ...entries.map((entry) => entry.path)])
      const expected = entries
        .filter((entry) => entry.path !== '/sw.js')
        .sort((a, b) => a.path.localeCompare(b.path))
      try {
        const before = monitor(context, server.origin, allowed)
        const page = await context.newPage()
        const response = await page.goto(server.origin)
        expect(response?.headers()['content-security-policy']).toContain("connect-src 'self'")
        await ready(page)
        const cached = await page.evaluate(async () => {
          const [name] = (await caches.keys()).filter((key) => key.startsWith('codedock-app-'))
          const cache = await caches.open(name)
          const inventory = await Promise.all(
            (await cache.keys()).map(async (request) => {
              const bytes = await (await cache.match(request))!.arrayBuffer()
              const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
              return {
                path: new URL(request.url).pathname,
                integrity: 'sha256-' + btoa(String.fromCharCode(...hash)),
              }
            }),
          )
          return inventory.sort((a, b) => a.path.localeCompare(b.path))
        })
        expect(cached).toEqual(expected)
        expect(cached.some((item) => item.path.endsWith('.wasm'))).toBe(true)
        expect(cached.some((item) => /worker.*\.js$/.test(item.path))).toBe(true)
        expect(cached.some((item) => /barcode-encoder.*\.js$/.test(item.path))).toBe(true)
        expect(cached.some((item) => item.path.endsWith('.woff2'))).toBe(true)
        // Exercise partial-cache recovery without opening Create or importing any image online.
        await page.evaluate(
          async (path) => {
            const [name] = (await caches.keys()).filter((key) => key.startsWith('codedock-app-'))
            await (await caches.open(name)).delete(path)
          },
          cached.find((item) => item.path.endsWith('.wasm'))!.path,
        )
        await page.reload()
        await ready(page)
        const stale = await page.evaluate(
          () =>
            new Promise<boolean>((resolve) => {
              const channel = new MessageChannel()
              channel.port1.onmessage = (event) => {
                channel.port1.close()
                resolve(event.data === true)
              }
              navigator.serviceWorker.controller!.postMessage(
                { type: 'codedock:offline-status', scripts: ['/assets/stale.js'] },
                [channel.port2],
              )
            }),
        )
        expect(stale).toBe(false)
        if (browserName === 'chromium' && process.platform === 'win32') {
          await execute('cmd.exe', ['/d', '/c', 'Start-CodeDock.cmd'], {
            cwd: root,
            env: { ...process.env, CODEDOCK_PORT: new URL(server.origin).port, CODEDOCK_NO_OPEN: '1' },
            timeout: 5000,
            windowsHide: true,
          })
        }
        expect([...before]).toEqual([])
        await context.close()
        await server.stop()
        context = await launch()
        await context.setOffline(true)
        const after = monitor(context, server.origin, allowed)
        const cold = await context.newPage()
        const exceptions: string[] = []
        cold.on('pageerror', (e) => exceptions.push(e.name))
        await cold.goto(server.origin + '/')
        await ready(cold)
        await cold.goto(server.origin + '/#create')
        const text = ' 0042\nGrüezi 🌍 '
        await cold.getByLabel('Text oder Zahlen').fill(text)
        const symbol = cold.getByAltText('Erzeugtes Code-Symbol').first()
        await expect(symbol).toBeVisible()
        const png = await symbol.evaluate(async (element) => {
          const image = element as HTMLImageElement
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.naturalWidth
          canvas.height = image.naturalHeight
          canvas.getContext('2d')!.drawImage(image, 0, 0)
          return canvas.toDataURL('image/png').split(',')[1]
        })
        const generated = Buffer.from(png, 'base64')
        await cold.goto(server.origin + '/#scan')
        const picker = cold.getByLabel('Barcode-Bild wählen')
        await picker.setInputFiles(fixture)
        await expect(cold.locator('.payload-text')).toHaveJSProperty(
          'textContent',
          'https://example.org/test-only?item=0012',
        )
        await cold.getByRole('button', { name: 'Nächster Scan' }).click()
        await picker.setInputFiles({ name: 'offline.png', mimeType: 'image/png', buffer: generated })
        await expect(cold.locator('.payload-text')).toHaveJSProperty('textContent', text)
        await cold.getByRole('button', { name: 'Mehr', exact: true }).click()
        await cold.getByText('Technische Details', { exact: true }).click()
        await expect(
          cold.getByText(Buffer.from(text, 'utf8').toString('base64'), { exact: true }),
        ).toBeVisible()
        expect([...after]).toEqual([])
        expect(exceptions).toEqual([])
      } finally {
        await context.close()
        await server.stop()
        await rm(profile, { recursive: true, force: true, maxRetries: 3 })
      }
    },
  )
}

test('an installed update waits for the previous client and preserves its saved collection', async ({
  browser,
}, testInfo) => {
  const sandbox = testInfo.outputPath('upgrade')
  await mkdir(join(sandbox, 'scripts'), { recursive: true })
  for (const name of ['serve.mjs', 'worker.template.js', 'precache.mjs'])
    await cp(join(root, 'scripts', name), join(sandbox, 'scripts', name))
  const previous = process.env.CODEDOCK_UPGRADE_BASE
  await cp(previous || join(root, 'dist'), join(sandbox, 'dist'), { recursive: true })
  if (!previous) {
    // Give the baseline its own revision while keeping this suite usable in a clean checkout.
    const htmlPath = join(sandbox, 'dist/index.html')
    await writeFile(
      htmlPath,
      (await readFile(htmlPath, 'utf8')).replace(
        '</head>',
        '<meta name="build" content="previous"></head>',
      ),
    )
    await execute(process.execPath, [join(sandbox, 'scripts/precache.mjs')])
  }
  const server = await testServer(sandbox)
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(server.origin + '/#create')
    await ready(page)
    const group = 'Sicherung vor dem Update'
    const exact = '000018\nältere Sammlung 🌍 '
    await page.getByLabel('Text oder Zahlen').fill(exact)
    await page.getByRole('button', { name: 'Speichern', exact: true }).click()
    const dialog = page.getByRole('dialog').last()
    await dialog.getByLabel('Name', { exact: true }).fill(group)
    if (!(await dialog.getByLabel('Kategorie', { exact: true }).isVisible())) {
      await dialog.getByText('Einordnen', { exact: true }).click()
    }
    await dialog.getByLabel('Kategorie', { exact: true }).fill('Privat')
    await dialog.getByLabel('Tags', { exact: true }).fill('Gerät, Archiv')
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    await page.goto(server.origin + '/#collection')
    const [original] = await storedRecords(page)
    // A previous-format backup may contain related converted variants with
    // their own recipe/decoder evidence. Import one through the old UI.
    const variant: SavedCode = {
      id: 'legacy-data-matrix-variant',
      groupId: original.groupId,
      name: 'Variante im Archiv',
      favorite: true,
      category: 'Belege',
      tags: ['früher'],
      createdAt: original.createdAt,
      updatedAt: original.updatedAt,
      options: {},
      source: 'converted',
      render: { format: 'datamatrix', text: '00072', gs1: false },
      payload: {
        text: '00072',
        format: 'datamatrix',
        formatLabel: 'Data Matrix',
        bytesBase64: 'MDAwNzI=',
        symbologyIdentifier: ']d1',
        isGS1: false,
        hasECI: false,
        contentType: 'Text',
        bytesECIBase64: null,
        metadata: { extra: '{"Version":"12x12"}', sequenceSize: -1, sequenceIndex: -1, sequenceId: '' },
      },
    }
    const backup = {
      application: 'CodeDock',
      version: 1,
      exportedAt: original.createdAt,
      codes: [variant],
    }
    await page.getByText('Backup und Speicher', { exact: true }).click()
    await page.getByLabel('Backup-Datei').setInputFiles({
      name: 'archiv.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup)),
    })
    await expect(page.getByText(variant.name, { exact: true }).first()).toBeVisible()
    const baseline = await storedRecords(page)
    expect(baseline).toHaveLength(2)
    const previousCache = await page.evaluate(async () =>
      (await caches.keys()).find((key) => key.startsWith('codedock-app-')),
    )
    await cp(join(root, 'dist'), join(sandbox, 'dist'), { recursive: true })
    const replacement = context.waitForEvent('serviceworker')
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())!.update()
    })
    await page.waitForFunction(
      async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state === 'installed',
    )
    expect(await page.evaluate(async () => caches.keys())).toContain(previousCache)
    // The waiting worker cannot evict assets used by this client; collection stays usable.
    await page.goto(server.origin + '/#collection')
    await expect(page.getByText(group, { exact: true }).first()).toBeVisible()
    const nextWorker = await replacement
    await page.close()
    // Opening a new client while the old worker still controls the origin
    // can postpone activation indefinitely. Observe cleanup from the worker.
    await expect
      .poll(() => nextWorker.evaluate(() => caches.keys()), { timeout: 15_000 })
      .not.toContain(previousCache)
    const upgraded = await context.newPage()
    await upgraded.goto(server.origin + '/#collection')
    await ready(upgraded)
    await expect.poll(() => upgraded.evaluate(async () => caches.keys())).not.toContain(previousCache)
    expect(await storedRecords(upgraded)).toEqual(baseline)
    await upgraded.getByText(group, { exact: true }).first().click()
    await expect(upgraded.locator('.payload-text')).toHaveJSProperty('textContent', exact)
  } finally {
    await context.close()
    await server.stop()
  }
})

// Chromium can coalesce rapid network changes. Confirm each transition
// from the page before the next one is requested.
async function reconnect(page: Page) {
  for (const offline of [true, false]) {
    const event = offline ? 'offline' : 'online'
    await page.evaluate((name) => {
      window.addEventListener(name, () => {
        document.documentElement.dataset.networkEvent = name
      }, { once: true })
    }, event)
    await page.context().setOffline(offline)
    await page.waitForFunction((name) => document.documentElement.dataset.networkEvent === name, event)
  }
}

test('a failed first install retries after reconnecting and repairs a missing reader', async ({
  browser,
}) => {
  const backend = await testServer(root)
  let allowReader = false
  let repairFailures = 0
  const proxy = createServer((incoming, outgoing) => {
    if (incoming.url?.endsWith('.wasm') && (!allowReader || repairFailures > 0)) {
      if (allowReader) repairFailures--
      outgoing.writeHead(503, { 'Cache-Control': 'no-store' }).end()
      return
    }
    const upstream = httpGet(new URL(incoming.url || '/', backend.origin), (response) => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers)
      response.pipe(outgoing)
    })
    upstream.on('error', () => outgoing.writeHead(502).end())
    upstream.end()
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const origin = 'http://127.0.0.1:' + (proxy.address() as AddressInfo).port
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(origin)
    await expect(page.locator('.device-status small').first()).toHaveText('Offline-Cache nicht bereit')
    expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(false)
    allowReader = true
    await reconnect(page)
    await ready(page)
    expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
    const wasmPath = await page.evaluate(async () => {
      const [name] = (await caches.keys()).filter((key) => key.startsWith('codedock-app-'))
      const cache = await caches.open(name)
      const asset = (await cache.keys()).find((file) => file.url.endsWith('.wasm'))!
      await cache.delete(asset)
      return new URL(asset.url).pathname
    })
    allowReader = false
    expect(
      await page.evaluate(async (path) => {
        try {
          return (await fetch(path)).ok
        } catch {
          return false
        }
      }, wasmPath),
    ).toBe(false)
    await expect(page.locator('.device-status small').first()).toHaveText('Offline-Cache nicht bereit')
    allowReader = true
    repairFailures = 1
    await reconnect(page)
    await ready(page)
    expect(repairFailures).toBe(0)
    expect(await page.evaluate(async (path) => Boolean(await caches.match(path)), wasmPath)).toBe(true)
  } finally {
    await context.close()
    await new Promise<void>((resolve) => {
      proxy.close(() => resolve())
      proxy.closeAllConnections()
    })
    await backend.stop()
  }
})
