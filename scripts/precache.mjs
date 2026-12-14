import { createHash } from 'node:crypto'
import { readFile, readdir, rename, writeFile } from 'node:fs/promises'

const dist = new URL('../dist/', import.meta.url)
const sha = (data) => createHash('sha256').update(data).digest('base64')
async function collect(path = '') {
  const result = []
  const entries = await readdir(new URL(path, dist), { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const rel = path + entry.name
    if (entry.isDirectory()) result.push(...(await collect(rel + '/')))
    else if (entry.isFile() && rel !== 'sw.js' && !rel.endsWith('.map')) result.push(rel)
  }
  return result.sort()
}

const assets = []
for (const path of await collect()) {
  const bytes = await readFile(new URL(path, dist))
  assets.push({ path: '/' + path, integrity: 'sha256-' + sha(bytes) })
}
for (const required of ['/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png']) {
  if (!assets.some((asset) => asset.path === required)) throw new Error('Missing PWA asset: ' + required)
}
if (!assets.some((asset) => asset.path.endsWith('.wasm')))
  throw new Error('Local WASM decoder missing from build.')

// Fail the build before publication if a launch resource points outside this
// release or was accidentally omitted while copying public assets.
const files = new Set(assets.map((asset) => asset.path))
const origin = 'https://codedock.invalid'
function requireLocalResource(reference) {
  const url = new URL(reference, origin)
  if (
    url.origin !== origin ||
    url.search ||
    !files.has(url.pathname === '/' ? '/index.html' : url.pathname)
  ) {
    throw new Error('Offline launch resource is missing or external: ' + reference)
  }
}
const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', dist), 'utf8'))
requireLocalResource(manifest.start_url)
for (const icon of manifest.icons) requireLocalResource(icon.src)
const html = await readFile(new URL('index.html', dist), 'utf8')
for (const [, reference] of html.matchAll(/<(?:link|script)\b[^>]*?\s(?:href|src)="([^"]+)"/gi))
  requireLocalResource(reference)

const template = await readFile(new URL('./worker.template.js', import.meta.url), 'utf8')
const revision = createHash('sha256')
  .update(template)
  .update(JSON.stringify(assets))
  .digest('hex')
  .slice(0, 24)
const worker = template
  .replace('__CACHE_NAME__', 'codedock-app-' + revision)
  .replace('/* ASSETS */ []', JSON.stringify(assets))
await writeFile(new URL('sw.js', dist), worker)
// Publish this commit marker last so a running server can swap complete builds.
const marker = new URL('.codedock-release.json', dist)
const pending = new URL('.codedock-release-' + process.pid + '.tmp', dist)
await writeFile(
  pending,
  JSON.stringify([...assets, { path: '/sw.js', integrity: 'sha256-' + sha(worker) }]),
)
await rename(pending, marker)
console.log('CodeDock offline package: ' + assets.length + ' files, build ' + revision)
