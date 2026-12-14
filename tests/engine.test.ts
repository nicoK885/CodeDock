import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import {
  advise,
  comparePayloads,
  conversionWarnings,
  generate,
  generateFromPayload,
  payloadHex,
  payloadIdentity,
  textPayload,
} from '../src/engine'
import { readerOptions, resultToPayload } from '../src/scanner/payload'
import type { Format, SymbolImage } from '../src/types'

const require = createRequire(import.meta.url)
beforeAll(() => {
  const wasm = readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm'))
  prepareZXingModule({ overrides: { wasmBinary: new Uint8Array(wasm).buffer } })
})
async function readImage(bytes: Uint8Array) {
  const results = await readBarcodes(bytes, readerOptions)
  expect(results).toHaveLength(1)
  return resultToPayload(results[0])
}
async function decode(symbol: SymbolImage) {
  return readImage(await sharp(Buffer.from(symbol.svg)).png().toBuffer())
}
const cases: [Format, string][] = [
  ['qr', 'Dokument 001'],
  ['microqr', '12345'],
  ['rmqr', 'horizont!'],
  ['datamatrix', 'square-007'],
  ['datamatrixrect', 'rect-007'],
  ['dmre', 'extended-007'],
  ['aztec', 'small-007'],
  ['pdf417', 'stacked-007'],
  ['code128', '000AB-007'],
  ['code39', '00123 ABC'],
  ['ean13', '4006381333931'],
  ['ean8', '96385074'],
  ['upca', '012345678905'],
  ['itf', '000123'],
]

describe('BWIPP SVG rendered by librsvg, read by local ZXing-C++', () => {
  it.each(cases)('%s reads as the intended symbol family and bytes', async (format, text) => {
    const image = generate(format, text)
    const result = await decode(image)
    // UPC-A has the same bars as a zero-prefixed EAN-13. The default decoder returns GTIN-13.
    const expected = format === 'upca' ? '0' + text : text
    expect(result.text).toBe(expected)
    expect(result.bytesBase64).toBe(btoa(expected))
    expect(result.format).toBe(format === 'upca' ? 'ean13' : format)
  })
  it.each([
    '0123456789'.repeat(7) + '01',
    'Ab3z9+'.repeat(12),
    'aB07-'.repeat(20),
    'aB07-'.repeat(220),
    '000001234',
    '  leading and trailing  ',
    '\nline 1\r\nline 2\n',
    ' \t\n ',
    'Grüezi Zürich 👩🏽‍💻',
    '\u0000A\u0004B\u001dC\u007f',
    'ä^FNC1^^^ECI000003',
    '🚲\\000026',
    '日本語，テスト',
    '\ufeffBOM',
  ])('QR preserves text and UTF-8 bytes for sample %#', async (text) => {
    const r = await decode(generate('qr', text))
    expect(r.text).toBe(text)
    expect(r.bytesBase64).toBe(Buffer.from(text).toString('base64'))
  })
  it.each(['qr', 'rmqr', 'datamatrix', 'datamatrixrect', 'dmre', 'pdf417', 'aztec'] as Format[])(
    '%s round-trips Unicode ECI',
    async (format) => {
      const text = 'ö^🦊'
      const r = await decode(generate(format, text))
      expect(r.text).toBe(text)
      expect(r.hasECI).toBe(true)
      expect(r.bytesBase64).toBe(Buffer.from(text).toString('base64'))
    },
  )
  it.each(['microqr', 'code128'] as Format[])(
    '%s uses Latin-1 with exact byte values',
    async (format) => {
      const r = await decode(generate(format, 'Zürich'))
      expect(r.text).toBe('Zürich')
      expect(r.bytesBase64).toBe(Buffer.from('Zürich', 'latin1').toString('base64'))
      expect(r.hasECI).toBe(false)
    },
  )
  it.each([
    ['code39', '+A /Z'],
    ['itf', '1234'],
    ['code128', 'aB3-'.repeat(18)],
    ['code128', '0'.repeat(72)],
    ['code128', 'Ab0-'.repeat(25)],
    ['code128', '\u0000A\u007fB'],
    ['code128', '5'.repeat(500)],
  ] as [Format, string][])('preserves linear edge case %s sample %#', async (format, text) => {
    const decoded = await decode(generate(format, text))
    expect(decoded.text).toBe(text)
    expect(decoded.bytesBase64).toBe(btoa(text))
  })
  it('includes a four-module white QR quiet zone on every side', async () => {
    const rgba = await sharp(Buffer.from(generate('qr', 'HELLO').svg))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const { width, height, channels } = rgba.info
    expect(width).toBe((21 + 8) * 6)
    expect(height).toBe(width)
    let firstInk = width
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (rgba.data[(y * width + x) * channels] < 128)
          firstInk = Math.min(firstInk, x, y, width - 1 - x, height - 1 - y)
      }
    expect(firstInk).toBe(24)
  })
  it.each(['L', 'M', 'Q', 'H'] as const)('honours QR correction %s', async (ecc) => {
    const r = await decode(generate('qr', 'ABC123', { ecc }))
    expect(JSON.parse(r.metadata!.extra).ECLevel).toBe(ecc)
  })
  it('selects genuine rectangles and square modules', async () => {
    for (const format of ['datamatrix', 'datamatrixrect', 'dmre', 'rmqr'] as const) {
      const image = generate(format, 'A123')
      const r = await decode(image)
      expect(r.format).toBe(format)
      expect(image.width === image.height).toBe(format === 'datamatrix')
      if (format === 'dmre') expect(r.symbologyIdentifier).toBe(']d7')
    }
  })
  it('escapes user text in exported labels and decodes the labelled export', async () => {
    const text = '<script>&"x"\n ä'
    const image = generate('qr', text, { label: true })
    expect(image.svg).not.toContain('<script>')
    expect(image.svg).toContain('&lt;script&gt;')
    expect((await decode(image)).text).toBe(text)
  })
  it('rejects oversized input yet supports the true version 40-L numeric capacity', async () => {
    const text = '0'.repeat(7089)
    expect((await decode(generate('qr', text, { ecc: 'L' }))).text).toBe(text)
    expect(() => generate('qr', text + '0', { ecc: 'L' })).toThrow()
    expect(() => generate('qr', 'a'.repeat(3000), { ecc: 'L' })).toThrow()
  })
  it.each([
    ['qr', ''],
    ['qr', '\ud800'],
    ['qr', 'a'.repeat(10_000)],
    ['code128', '𐀀'],
    ['code39', 'mixed'],
    ['code39', '*'],
    ['itf', '123'],
    ['itf', '12A4'],
    ['ean13', '4006381333932'],
    ['ean13', '400638133393'],
    ['ean8', '96385075'],
    ['upca', '012345678906'],
    ['upca', '01234567890'],
    ['ean8', ' 6385074'],
    ['microqr', '😀'],
    ['datamatrixrect', 'A'.repeat(1000)],
    ['rmqr', 'A'.repeat(1000)],
  ] as [Format, string][])('refuses unsupported %s sample %#', (format, text) =>
    expect(() => generate(format, text)).toThrow(),
  )
})

describe('Reference fixtures and conversion', () => {
  const fixture = (name: string) =>
    readImage(readFileSync(new URL('./fixtures/engine/' + name, import.meta.url)))
  it('reads independently generated Segno Micro QR', async () => {
    const p = await fixture('segno-micro.png')
    expect([p.format, p.text, p.bytesBase64]).toEqual(['microqr', '000716', btoa('000716')])
  })
  it.each([
    ['zint-dmre.png', 'dmre', 'EXTENSION-31', '8x48'],
    ['zint-rmqr.png', 'rmqr', 'rMQR-007', 'R11x43'],
  ])('recognises independent rectangular fixture %s', async (name, format, text, version) => {
    const p = await fixture(name)
    expect([p.format, p.text, p.bytesBase64]).toEqual([format, text, btoa(text)])
    expect(JSON.parse(p.metadata!.extra).Version).toBe(version)
  })
  it('preserves the ECI stream across an independent Segno QR to Aztec conversion', async () => {
    const p = await fixture('segno-eci-qr.png')
    expect(p.text).toBe(' 00Äé\n🦊 ')
    expect(p.hasECI).toBe(true)
    const output = await decode(generateFromPayload('aztec', p))
    expect(comparePayloads(p, output).status).toBe('verified')
  })
  it('deduplicates scans with different masks while keeping special content distinct', async () => {
    const text = 'Grüezi \\000026'
    const created = textPayload('qr', text)
    const scan = await decode(generate('qr', text))
    expect(payloadIdentity(created)).toBe(payloadIdentity(scan))
    expect(payloadIdentity(scan)).toBe(
      payloadIdentity({
        ...scan,
        metadata: { ...scan.metadata!, extra: '{"DataMask":2,"ECLevel":"L"}' },
      }),
    )
    expect(payloadIdentity(scan)).not.toBe(
      payloadIdentity({ ...scan, metadata: { ...scan.metadata!, extra: '{"ReaderInit":true}' } }),
    )
    expect(payloadIdentity(scan)).not.toBe(
      payloadIdentity({ ...scan, metadata: { ...scan.metadata!, sequenceSize: 3 } }),
    )
    expect(payloadIdentity(scan)).not.toBe(payloadIdentity({ ...scan, symbologyIdentifier: ']Q5' }))
  })
  it.each(['qr', 'datamatrix', 'datamatrixrect', 'dmre', 'aztec', 'code128', 'rmqr'] as Format[])(
    'preserves FNC1 and GS bytes from independent Zint fixture in %s',
    async (target) => {
      const p = await fixture('zint-gs1.png')
      expect(p.text).toBe('010950110153000310ABC\x1d210007')
      expect([p.isGS1, p.symbologyIdentifier]).toEqual([true, ']d2'])
      expect(conversionWarnings(p, target)).toEqual([])
      const output = await decode(generateFromPayload(target, p))
      expect(comparePayloads(p, output).status).toBe('verified')
    },
  )
  it('warns before loss of FNC1 and reports a difference after conversion', async () => {
    const p = await fixture('zint-gs1.png')
    expect(conversionWarnings(p, 'pdf417').join()).toContain('FNC1')
    const output = await decode(generateFromPayload('pdf417', p))
    expect(comparePayloads(p, output).status).toBe('differs')
  })
  it('compares exact bytes, missing bytes, supplementary metadata and segmented ECI', async () => {
    const p = await fixture('segno-eci-qr.png')
    expect(payloadHex(p)).toBe('20 30 30 C3 84 C3 A9 0A F0 9F A6 8A 20')
    expect(comparePayloads(p, { ...p, bytesBase64: 'QQ==' }).status).toBe('differs')
    expect(comparePayloads(p, { ...p, bytesBase64: null }).status).toBe('unverified')
    expect(comparePayloads(p, { ...p, bytesECIBase64: null }).status).toBe('unverified')
    expect(comparePayloads(p, { ...p, bytesECIBase64: btoa(']Q2\\000003ABC') }).status).toBe('differs')
    expect(
      comparePayloads(p, { ...p, metadata: { ...p.metadata!, sequenceIndex: 0, sequenceSize: 2 } })
        .status,
    ).toBe('unverified')
    expect(
      comparePayloads(p, { ...p, metadata: { ...p.metadata!, extra: '{"ReaderInit":true}' } }).status,
    ).toBe('unverified')
    expect(comparePayloads(p, { ...p, symbologyIdentifier: ']Q5' }).status).toBe('unverified')
  })
  it('retains known original format and recommends feasible formats without substituting', () => {
    expect(advise('original', 'ABC', 'code39').map((a) => a.format)).toEqual(['code39'])
    expect(advise('original', 'abc', 'code39')).toEqual([])
    expect(advise('narrow', 'A123').map((a) => a.format)).toEqual(
      expect.arrayContaining(['code128', 'datamatrixrect', 'dmre', 'rmqr']),
    )
    expect(advise('product', '4006381333931').map((a) => a.format)).toEqual(['ean13'])
    expect(advise('product', 'invalid')).toEqual([])
    expect(advise('phone', 'Grüezi')).toContainEqual(expect.objectContaining({ format: 'qr' }))
    expect(textPayload('qr', ' 🚲 ').bytesBase64).toBe(Buffer.from(' 🚲 ').toString('base64'))
  })
})
