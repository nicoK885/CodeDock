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

for (const [format, text] of [
  ['qr', '  00017\nGrüezi 🦊 <x>& '],
  ['dmre', 'c0dE-'.repeat(12)],
  ['code128', '0AbZ'.repeat(25)],
]) {
  test('downloads and reads both export formats for ' + format, async ({ page }) => {
    await page.goto('/#create')
    await page.getByRole('button', { name: 'Optionen' }).click()
    await page.getByLabel('Codeformat').selectOption(format)
    await page.getByLabel('Text oder Zahlen').fill(text)
    await page.getByLabel('Lesbare Beschriftung anzeigen').check()
    await page.getByRole('button', { name: 'Optionen' }).click()
    await page.getByRole('button', { name: 'Exportieren' }).click()
    let exportedPng: Buffer | undefined
    for (const extension of ['png', 'svg']) {
      const downloadEvent = page.waitForEvent('download')
      await page.getByRole('button', { name: extension.toUpperCase(), exact: true }).click()
      const download = await downloadEvent
      expect(download.suggestedFilename()).toBe('CodeDock-' + format + '.' + extension)
      const file = await readFile((await download.path())!)
      let bitmap: Buffer
      if (extension === 'svg') {
        expect(file.toString('utf8')).toContain('<svg')
        bitmap = await sharp(file).png().toBuffer()
      } else {
        expect((await sharp(file).metadata()).format).toBe('png')
        exportedPng = file
        bitmap = file
      }
      const hits = await readBarcodes(bitmap, readerOptions)
      expect(hits).toHaveLength(1)
      const p = resultToPayload(hits[0])
      expect(p.format).toBe(format)
      expect(p.text).toBe(text)
      expect(p.bytesBase64).toBe(Buffer.from(text, 'utf8').toString('base64'))
    }
    await page.goto('/#scan')
    await page.getByLabel('Barcode-Bild wählen').setInputFiles({
      name: 'export.png',
      mimeType: 'image/png',
      buffer: exportedPng!,
    })
    await expect(page.locator('pre.payload-text')).toBeVisible()
    expect(await page.locator('pre.payload-text').textContent()).toBe(text)
  })
}

test('72 digits remain byte-exact on the phone fullscreen presentation', async ({ page }) => {
  const digits = '000012345678'.repeat(6)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#create')
  await expect(page.getByLabel('Codeformat')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Vollbild', exact: true })).toBeDisabled()
  await expect(page.locator('.create-print-stage img')).toHaveCount(0)
  await page.getByLabel('Text oder Zahlen').fill(digits)
  await expect(page.getByText(/72 Zeichen.*72 Bytes/)).toBeVisible()
  const show = page.getByRole('button', { name: 'Vollbild', exact: true })
  await expect(show).toBeInViewport({ ratio: 1 })
  await show.click()
  const dialog = page.getByRole('dialog', { name: 'Code im Vollbild' })
  const image = dialog.getByAltText('Erzeugtes Code-Symbol')
  const scan = await readBarcodes(await image.screenshot(), readerOptions)
  expect(scan).toHaveLength(1)
  expect(resultToPayload(scan[0]).bytesBase64).toBe(Buffer.from(digits).toString('base64'))
  await dialog.getByRole('button', { name: 'Schliessen' }).click()
  await expect(page.getByLabel('Text oder Zahlen')).toHaveValue(digits)
})

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 440 },
]) {
  test(
    'keeps the live preview and Vollbild visible when editing at ' +
      viewport.width +
      '×' +
      viewport.height,
    async ({ page }) => {
      await page.setViewportSize(viewport)
      await page.goto('/#create')
      const field = page.getByLabel('Text oder Zahlen')
      await field.fill('000012345678'.repeat(6))
      await expect(field).toBeFocused()
      await expect(page.getByAltText('Erzeugtes Code-Symbol')).toBeInViewport({ ratio: 1 })
      const full = page.getByRole('button', { name: 'Vollbild', exact: true })
      await expect(full).toBeInViewport({ ratio: 1 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width)
      await full.click()
      await expect(page.getByRole('dialog', { name: 'Code im Vollbild' })).toBeVisible()
    },
  )
}
