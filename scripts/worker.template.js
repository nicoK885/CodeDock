const cacheName = '__CACHE_NAME__'
const entries = /* ASSETS */ []
const byPath = new Map(entries.map((entry) => [entry.path, entry]))
const requestFor = ({ path, integrity }) =>
  new Request(path, { integrity, cache: 'reload', redirect: 'error', credentials: 'same-origin' })

self.addEventListener('install', (event) => {
  // Capture only caches that predate this installation. An activating worker
  // must never remove a newer revision that is concurrently being installed.
  event.waitUntil(
    (async () => {
      const older = (await caches.keys()).filter(
        (name) => name.startsWith('codedock-app-') && name !== cacheName,
      )
      const cache = await caches.open(cacheName)
      // addAll commits every digest-checked resource together or none at all.
      await cache.addAll(entries.map(requestFor))
      // Worker globals can disappear before activation. Keep the retirement list
      // in this private cache entry, outside the request allowlist.
      await cache.put('/.codedock-older-caches', new Response(JSON.stringify(older)))
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      const marker = await cache.match('/.codedock-older-caches')
      if (marker) {
        const older = await marker.json()
        for (const name of older) {
          if (typeof name === 'string' && name.startsWith('codedock-app-') && name !== cacheName)
            await caches.delete(name)
        }
        await cache.delete('/.codedock-older-caches')
      }
      await self.clients.claim()
    })(),
  )
})

let inventoryCheck
async function checkInventory() {
  const cache = await caches.open(cacheName)
  const keys = new Set((await cache.keys()).map((key) => new URL(key.url).pathname))
  const missing = entries.filter((entry) => !keys.has(entry.path))
  if (missing.length) await cache.addAll(missing.map(requestFor))
}

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'codedock:offline-status' || !event.ports[0]) return
  const port = event.ports[0]
  const scripts = event.data.scripts
  if (!Array.isArray(scripts) || !scripts.length || scripts.some((path) => !byPath.has(path))) {
    port.postMessage(false)
    return
  }
  // Multiple clients share a single repair pass. A complete cache is checked
  // entirely on-device even if the browser still reports being online.
  inventoryCheck ??= checkInventory().finally(() => {
    inventoryCheck = undefined
  })
  event.waitUntil(
    inventoryCheck.then(
      () => port.postMessage(true),
      () => port.postMessage(false),
    ),
  )
})

async function serve(entry) {
  let cache
  try {
    cache = await caches.open(cacheName)
    const cached = await cache.match(entry.path)
    if (cached) return cached
  } catch {
    // A temporary CacheStorage failure can still be recovered online.
  }
  let repaired = false
  try {
    const response = await fetch(requestFor(entry))
    if (response.ok && cache) {
      try {
        await cache.put(entry.path, response.clone())
        repaired = true
      } catch {
        // Quota or write failure must not hide successfully fetched content.
      }
    }
    return response
  } finally {
    if (!repaired) {
      // A window may have previously seen a complete cache. Invalidate that
      // result if a first-use resource has disappeared since its last check.
      const clients = await self.clients.matchAll({ type: 'window' })
      for (const client of clients) client.postMessage('codedock:cache-incomplete')
    }
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  const entry = byPath.get(path)
  if (!entry || url.search) return
  event.respondWith(serve(entry))
})
