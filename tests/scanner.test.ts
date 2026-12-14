import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { inspectImage, MAX_IMAGE_BYTES } from '../src/scanner/image'
import { readerOptions, resultToPayload } from '../src/scanner/payload'

const personal = '  00072\nGrüezi 🌍\t '
const url = 'https://example.org/test-only?item=0012'
const fixture = (name: string) =>
  readFile(new URL('./scanner-fixtures/' + name + '.png', import.meta.url))
async function decode(png: Buffer) {
  return (await readBarcodes(new Uint8Array(png), readerOptions))
    .filter((r) => r.isValid)
    .map(resultToPayload)
}

beforeAll(async () => {
  const resolver = createRequire(import.meta.url)
  const wasmBinary = new Uint8Array(
    await readFile(resolver.resolve('zxing-wasm/reader/zxing_reader.wasm')),
  )
  await prepareZXingModule({ overrides: { wasmBinary: wasmBinary.buffer }, fireImmediately: true })
})

describe('independent Segno references', () => {
  it('preserves exact UTF-8 bytes, whitespace, line breaks and explicit ECI', async () => {
    const [result] = await decode(await fixture('personal'))
    expect(result.text).toBe(personal)
    expect(result.bytesBase64).toBe(Buffer.from(personal).toString('base64'))
    expect(result.hasECI).toBe(true)
    expect(result.bytesECIBase64).not.toBe(result.bytesBase64)
    expect(result.symbologyIdentifier).toMatch(/^\]Q/)
  })

  it('recognises Micro QR and preserves its digits', async () => {
    const [result] = await decode(await fixture('micro'))
    expect(result).toMatchObject({ format: 'microqr', text: '12345' })
  })

  it('reads multiple codes, including a rotated symbol, in one frame', async () => {
    const first = await fixture('personal')
    const second = await sharp(await fixture('url'))
      .rotate(90)
      .png()
      .toBuffer()
    const both = await sharp({ create: { width: 680, height: 320, channels: 3, background: '#fff' } })
      .composite([
        { input: first, left: 30, top: 20 },
        { input: second, left: 345, top: 46 },
      ])
      .png()
      .toBuffer()
    expect((await decode(both)).map((x) => x.text).sort()).toEqual([personal, url].sort())
  })

  it('reads a rotated, inverted independent code', async () => {
    const transformed = await sharp(await fixture('url'))
      .rotate(270)
      .negate({ alpha: false })
      .png()
      .toBuffer()
    expect((await decode(transformed))[0].text).toBe(url)
  })

  it('reads a tightly cropped and moderately degraded JPEG', async () => {
    const fixtureImage = await fixture('personal')
    const { width, height } = await sharp(fixtureImage).metadata()
    const transformed = await sharp(fixtureImage)
      .extract({ left: 13, top: 13, width: width! - 26, height: height! - 26 })
      .blur(0.65)
      .jpeg({ quality: 45 })
      .toBuffer()
    expect((await decode(transformed))[0].text).toBe(personal)
  })
})

describe('bounded image inputs', () => {
  it.each(['png', 'jpeg', 'webp'] as const)(
    'reads actual %s dimensions independent of the supplied MIME',
    async (format) => {
      const input = await sharp({ create: { width: 150, height: 49, channels: 3, background: 'white' } })
        .toFormat(format)
        .toBuffer()
      expect(
        await inspectImage(new Blob([new Uint8Array(input)], { type: 'application/octet-stream' })),
      ).toEqual({ mime: 'image/' + format, width: 150, height: 49 })
    },
  )
  it('rejects oversized input, oversized pixels and truncated images', async () => {
    await expect(inspectImage(new Blob([new Uint8Array(MAX_IMAGE_BYTES + 1)]))).rejects.toThrow('12 MiB')
    const png = await fixture('url')
    await expect(inspectImage(new Blob([new Uint8Array(png.subarray(0, 32))]))).rejects.toThrow()
    png.writeUInt32BE(50000, 16)
    await expect(inspectImage(new Blob([new Uint8Array(png)]))).rejects.toThrow('20 Megapixel')
  })
  it('rejects mislabeled SVG markup and corrupt JPEG segments', async () => {
    await expect(
      inspectImage(new Blob(['<svg width="400" height="200"></svg>'], { type: 'image/png' })),
    ).rejects.toThrow()
    await expect(
      inspectImage(
        new Blob([
          new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff, ...new Array<number>(64).fill(0)]),
        ]),
      ),
    ).rejects.toThrow()
  })
})
