import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { generate } from '../src/engine'
import { readerOptions, resultToPayload } from '../src/scanner/payload'
import type { QrStyle } from '../src/types'

beforeAll(() => {
  const require = createRequire(import.meta.url)
  const wasm = readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm'))
  prepareZXingModule({ overrides: { wasmBinary: new Uint8Array(wasm).buffer } })
})

describe('Violet Orbit QR appearance', () => {
  for (const style of ['rounded', 'circle'] as QrStyle[]) {
    it.each([
      '000012345678'.repeat(6), 'Ab3z9+'.repeat(12),
      'https://example.org/a?b=123', '  Gr\u00fcezi \u{1f680}\n ',
      '0'.repeat(600), 'hello',
    ])(style+' retains text and raw bytes: %#', async text => {
      const symbol = generate('qr', text, { qrStyle: style })
      const normal = generate('qr', text)
      expect(symbol.svg).not.toBe(normal.svg)
      if (style === 'rounded') {
        expect(symbol.svg).toMatch(/Q[0-9]/)
        expect(symbol.width).toBe(normal.width)
      } else {
        expect(symbol.svg).toContain('<circle ')
        expect(symbol.width).toBeGreaterThan(normal.width * Math.SQRT2)
      }
      for (const target of [symbol.width, 320]) {
        const bitmap = await sharp(Buffer.from(symbol.svg)).resize(target,target)
          .flatten({ background:'#ffffff' }).png().toBuffer()
        const hits = await readBarcodes(bitmap,readerOptions)
        expect(hits).toHaveLength(1)
        const result = resultToPayload(hits[0])
        expect(result.text).toBe(text)
        expect(result.bytesBase64).toBe(Buffer.from(text).toString('base64'))
      }
    })
  }
  it('keeps the circular ring complete and corners transparent', async () => {
    const symbol = generate('qr','example',{qrStyle:'circle'})
    const {data,info} = await sharp(Buffer.from(symbol.svg)).ensureAlpha().raw().toBuffer({resolveWithObject:true})
    const pixel = (x:number,y:number) => [...data.subarray((y*info.width+x)*4,(y*info.width+x)*4+4)]
    const mid = Math.floor(info.width/2)
    for (const [x,y] of [[mid,2],[2,mid],[mid,info.height-3],[info.width-3,mid]]) {
      const [r,g,b,a]=pixel(x,y)
      expect(a).toBeGreaterThan(200)
      expect(b).toBeGreaterThan(r)
      expect(r).toBeGreaterThan(g)
    }
    for (const [x,y] of [[0,0],[0,info.height-1],[info.width-1,0],[info.width-1,info.height-1]])
      expect(pixel(x,y)[3]).toBe(0)
  })
  it('leaves other formats unchanged and classic QR byte-identical', () => {
    expect(generate('qr','hello',{qrStyle:'classic'})).toEqual(generate('qr','hello'))
    expect(generate('datamatrixrect','0'.repeat(72),{qrStyle:'circle'}))
      .toEqual(generate('datamatrixrect','0'.repeat(72)))
  })
})
