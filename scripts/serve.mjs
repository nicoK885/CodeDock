import { spawn } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
const port = Number(process.env.CODEDOCK_PORT ?? 4188)
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Ungültiger Port.')
const address = 'http://127.0.0.1:' + port
const headers = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
}
const mimes = {
  '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
}

const marker = join(root, '.codedock-release.json')
let current
let previous
let stamp
let loading

async function refresh() {
  const updated = (await stat(marker, { bigint: true })).mtimeNs
  if (updated === stamp) return
  const entries = JSON.parse(await readFile(marker, 'utf8'))
  const next = new Map()
  for (const { path, integrity } of entries) {
    if (
      !/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/.test(path) ||
      !Object.hasOwn(mimes, extname(path)) ||
      path.split('/').some((name) => name.startsWith('.'))
    )
      throw new Error('Invalid release entry')
    const bytes = await readFile(join(root, path))
    if ('sha256-' + createHash('sha256').update(bytes).digest('base64') !== integrity)
      throw new Error('Incomplete release')
    next.set(path, bytes)
  }
  if (!next.has('/sw.js') || !next.has('/index.html')) throw new Error('Incomplete release')
  previous = current
  current = next
  stamp = updated
}
async function currentRelease() {
  loading ??= refresh().finally(() => {
    loading = undefined
  })
  try {
    await loading
  } catch (error) {
    // Vite may be replacing dist. Keep serving the coherent prior release.
    if (!current) throw error
  }
}
try {
  await currentRelease()
} catch {
  console.error('Vollständiger Produktionsbuild fehlt. Bitte zuerst npm run build ausführen.')
  process.exit(1)
}
const server = createServer(async (request, response) => {
  for (const [key, value] of Object.entries(headers)) response.setHeader(key, value)
  const deny = (status, message) => {
    response.writeHead(status, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    })
    response.end(message)
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return deny(405, 'Method not allowed')
  try {
    const host = request.headers.host ?? ''
    if (!/^(?:localhost|127\.0\.0\.1|[a-z0-9-]+\.[a-z0-9-]+\.ts\.net)(?::\d+)?$/i.test(host))
      return deny(403, 'Forbidden')
    const url = new URL(request.url ?? '/', address)
    if (url.search || url.username || url.password) return deny(404, 'Not found')
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    await currentRelease()
    const bytes = current.get(path) ?? (path.startsWith('/assets/') ? previous?.get(path) : undefined)
    if (!bytes) return deny(404, 'Not found')
    response.writeHead(200, {
      'Content-Type': mimes[extname(path)],
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Content-Length': bytes.length,
      'X-CodeDock-App': '1',
    })
    if (request.method === 'HEAD') return response.end()
    response.end(bytes)
  } catch {
    if (!response.headersSent) deny(404, 'Not found')
    else response.destroy()
  }
})
function openBrowser() {
  if (process.platform === 'win32' && process.env.CODEDOCK_NO_OPEN !== '1') {
    const opener = spawn('explorer.exe', [address], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    opener.on('error', () => console.log('CodeDock im Browser öffnen: ' + address))
    opener.unref()
  }
}
server.on('error', async (error) => {
  if (error.code === 'EADDRINUSE' && process.argv.includes('--open')) {
    try {
      const result = await fetch(address + '/sw.js', {
        signal: AbortSignal.timeout(1500),
        redirect: 'error',
      })
      if (
        result.headers.get('X-CodeDock-App') === '1' &&
        (await result.text()) === current.get('/sw.js').toString('utf8')
      ) {
        openBrowser()
        return
      }
    } catch {
      /* Show the conflict. Never interrupt another service. */
    }
  }
  console.error('CodeDock konnte Port ' + port + ' nicht öffnen (' + error.code + ').')
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => {
  console.log('CodeDock ist lokal erreichbar: http://127.0.0.1:' + server.address().port)
  if (process.argv.includes('--open')) openBrowser()
})
