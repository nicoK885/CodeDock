import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import sharp from 'sharp'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { readerOptions, resultToPayload } from '../src/scanner/payload'

test.beforeAll(async () => {
  const require = createRequire(import.meta.url)
  const wasm = await readFile(require.resolve('zxing-wasm/reader/zxing_reader.wasm'))
  prepareZXingModule({ overrides: { wasmBinary: new Uint8Array(wasm).buffer } })
})

for (const style of ['rounded','circle']) {
  test('round appearance '+style+' survives export and import', async ({page}) => {
    const text = '000012345678'.repeat(6)
    await page.goto('/#create')
    await page.getByLabel('Text oder Zahlen').fill(text)
    await page.getByRole('button',{name:'Optionen',exact:true}).click()
    await page.getByLabel('QR-Design').selectOption(style)
    await page.getByRole('button',{name:'Optionen',exact:true}).click()
    await page.getByRole('button',{name:'Exportieren',exact:true}).click()
    let png: Buffer | undefined
    for (const extension of ['PNG','SVG']) {
      const event = page.waitForEvent('download')
      await page.getByRole('button',{name:extension,exact:true}).click()
      const file = await readFile((await (await event).path())!)
      const bitmap = extension === 'SVG' ? await sharp(file).png().toBuffer() : file
      if (extension==='PNG') png=bitmap
      const hits = await readBarcodes(bitmap,readerOptions)
      expect(hits).toHaveLength(1)
      expect(resultToPayload(hits[0]).text).toBe(text)
      expect(resultToPayload(hits[0]).bytesBase64).toBe(Buffer.from(text).toString('base64'))
    }
    await page.goto('/#scan')
    await page.locator('input[type=file]').first().setInputFiles({name:'qr.png',mimeType:'image/png',buffer:png!})
    await expect(page.locator('pre.payload-text')).toHaveText(text)
  })
}
