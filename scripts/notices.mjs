import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ZXING_CPP_COMMIT, ZXING_WASM_VERSION } from 'zxing-wasm/reader'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (path) => readFile(join(root, path), 'utf8')
const lock = JSON.parse(await read('package-lock.json'))
const native = JSON.parse(await read('docs/licenses/reader-notices.json'))
const ocrFonts = JSON.parse(await read('docs/licenses/bwip-fonts.json'))
if (native.zxingWasmVersion !== ZXING_WASM_VERSION || native.zxingCppCommit !== ZXING_CPP_COMMIT) {
  throw new Error(
    'Die Lizenztexte für den ZXing-Reader gehören zu einer anderen Version. Bitte beim Dependency-Update abgleichen.',
  )
}

// Include all non-dev lock entries (also their type-only helpers) and the
// bundlers whose client helpers may be inlined into the production entry point.
const bundlers = new Set(['node_modules/vite', 'node_modules/rolldown'])
const packages = []
for (const [location, locked] of Object.entries(lock.packages)) {
  if (!location || (locked.dev && !bundlers.has(location))) continue
  const manifest = JSON.parse(await read(location + '/package.json'))
  if (manifest.version !== locked.version)
    throw new Error('Installierte Version stimmt nicht mit dem Lockfile überein: ' + manifest.name)
  const files = (await readdir(join(root, location), { withFileTypes: true }))
    .filter(
      (entry) =>
        entry.isFile() &&
        /^(?:(?:third[-_]party[-_])?(?:licenses?|licences?|notices?)|copying|copyright)(?:$|[._-])/i.test(
          entry.name,
        ),
    )
    .map((entry) => entry.name)
    .sort()
  if (!files.length) throw new Error('Lizenzdatei für ' + manifest.name + ' fehlt.')
  packages.push({
    name: manifest.name,
    version: locked.version,
    license: manifest.license,
    notices: await Promise.all(
      files.map(async (file) => ({ file, text: await read(location + '/' + file) })),
    ),
  })
}
packages.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

const bwipPath = 'node_modules/bwip-js/'
const postscript = await read(bwipPath + 'barcode.ps')
const bwipp = postscript.split('% --BEGIN TEMPLATE--')[0]
const bwippVersion = /Barcode Writer in Pure PostScript - Version (\S+)/.exec(bwipp)?.[1]
const fontPath = 'src/stb_truetype.js'
const stb = (await read(bwipPath + fontPath)).split('var STBTT =')[0]
if (!bwippVersion || !bwipp.includes('Copyright (c)') || !stb.includes('2017 Sean Barrett')) {
  throw new Error('BWIPP- oder stb-Lizenzblock hat sich geändert. Bitte die Quelltexte prüfen.')
}

const stripComments = (value, prefix) =>
  value
    .split(/\r?\n/)
    .map((line) => line.replace(prefix, ''))
    .join('\n')
    .trim()
const notices = {
  application: 'CodeDock',
  version: lock.packages[''].version,
  packages,
  embedded: [
    {
      name: 'Barcode Writer in Pure PostScript',
      version: bwippVersion,
      source: 'bwip-js/barcode.ps',
      license: 'MIT',
      text: stripComments(bwipp.replace('%!PS', ''), /^% ?/),
    },
    {
      name: basename(fontPath),
      version: lock.packages['node_modules/bwip-js'].version,
      source: 'bwip-js/' + fontPath,
      license: 'MIT',
      text: stripComments(stb, /^\/\/ ?/),
    },
    ...ocrFonts,
    ...native.entries,
  ],
}
await mkdir(join(root, 'dist'), { recursive: true })
await writeFile(join(root, 'dist/THIRD-PARTY-NOTICES.json'), JSON.stringify(notices, null, 2) + '\n')
