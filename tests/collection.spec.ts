import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

async function openBackup(page: Page) {
  await page.goto('/#collection')
  await page.getByText('Backup und Speicher', { exact: true }).click()
}
test('original raster opt-in, backup, deletion, rejected import, restore and repeat restore', async ({
  page,
}) => {
  await page.goto('/#scan')
  await page.getByText('Scan-Optionen', { exact: true }).click()
  await page.getByLabel('Originalbild zum späteren Speichern übernehmen').check()
  await page.getByLabel('Barcode-Bild wählen').setInputFiles(resolve('tests/scanner-fixtures/url.png'))
  await page.getByRole('button', { name: 'Mehr' }).click()
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Mit Bild')
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await openBackup(page)
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Backup exportieren' }).click()
  const download = await downloaded
  const bytes = await readFile((await download.path())!)
  const backup = JSON.parse(bytes.toString())
  expect(backup.codes).toHaveLength(1)
  expect(backup.codes[0].originalImage).toBe(
    'data:image/png;base64,' +
      (await readFile(resolve('tests/scanner-fixtures/url.png'))).toString('base64'),
  )
  async function restore(file: { name: string; mimeType: string; buffer: Buffer }) {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Backup importieren' }).click()
    await (await chooser).setFiles(file)
  }
  await restore({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"broken":'),
  })
  await expect(page.getByRole('alert')).toContainText('kein gültiges JSON')
  await expect(page.getByRole('button', { name: /Mit Bild QR Code/ })).toBeVisible()
  await page.getByRole('button', { name: 'Sammlung leeren' }).click()
  await dialog.getByRole('button', { name: 'Endgültig löschen' }).click()
  await expect(page.getByText('Deine Sammlung ist noch leer')).toBeVisible()
  await restore({ name: 'backup.json', mimeType: 'application/json', buffer: bytes })
  await expect(page.getByRole('button', { name: /Mit Bild QR Code/ })).toBeVisible()
  await restore({ name: 'again.json', mimeType: 'application/json', buffer: bytes })
  await expect(page.getByText('0 Einträge importiert.')).toBeVisible()
  await page.getByRole('button', { name: /Mit Bild QR Code/ }).click()
  await dialog.getByText('Gespeichertes Originalbild').click()
  await expect(dialog.getByAltText('Gespeichertes Original')).toBeVisible()
})
test('UPC-A converted variant retains generation format in addition to independent 13-digit result', async ({
  page,
}) => {
  await page.goto('/#create')
  await page.getByLabel('Text oder Zahlen').fill('012345678905')
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Original QR')
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await page.goto('/#collection')
  await page.getByRole('button', { name: /Original QR QR Code/ }).click()
  await page.getByText('Format umwandeln').click()
  await page.getByLabel('Zielformat').selectOption('upca')
  const ack = page.getByLabel('Mit diesen Einschränkungen umwandeln')
  if (await ack.isVisible()) await ack.check()
  await page.getByRole('button', { name: 'Erzeugen und prüfen' }).click()
  await expect(page.getByText('Nutzdaten weichen ab')).toBeVisible()
  await page
    .locator('.conversion-result')
    .getByRole('button', { name: 'Speichern', exact: true })
    .click()
  await page.getByRole('dialog').last().getByLabel('Name', { exact: true }).fill('UPC Variante')
  await page.getByRole('dialog').last().getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page.getByText('In der Sammlung gespeichert.')).toBeVisible()
  await page.getByRole('dialog').first().getByRole('button', { name: 'Schliessen', exact: true }).click()
  await page.getByRole('button', { name: /UPC Variante UPC-A/ }).click()
  await expect(page.locator('.payload-text')).toHaveJSProperty('textContent', '0012345678905')
  await page.getByRole('button', { name: 'Symbol rekonstruieren und prüfen' }).click()
  await expect(page.getByRole('button', { name: 'Vollbild', exact: true })).toBeEnabled()
})

test('offline template, PNG transfer, explicit save and JSON restore on the same device', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await expect(page.locator('.device-status small')).toHaveText('Offline bereit')
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('link', { name: 'Erstellen' }).click()
  await page.getByRole('button', { name: 'Optionen' }).click()
  await page.getByLabel('Vorlage', { exact: true }).selectOption('telephone')
  await page.getByLabel('Telefonnummer', { exact: true }).fill('+00 00 000 00 00')
  await page.getByRole('button', { name: 'Exportieren' }).click()
  const pngDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'PNG', exact: true }).click()
  const image = await readFile((await (await pngDownload).path())!)
  await page.getByRole('link', { name: 'Scannen' }).click()
  await page
    .getByLabel('Barcode-Bild wählen')
    .setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: image })
  const exact = 'tel:+00000000000'
  await expect(page.locator('.payload-text')).toHaveJSProperty('textContent', exact)
  await page.getByRole('button', { name: 'Mehr' }).click()
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Offline-Test')
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('link', { name: 'Sammlung' }).click()
  await page.getByText('Backup und Speicher', { exact: true }).click()
  const jsonDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Backup exportieren' }).click()
  const backup = await readFile((await (await jsonDownload).path())!)
  expect(JSON.parse(backup.toString()).codes[0].payload.text).toBe(exact)
  await page.getByRole('button', { name: 'Sammlung leeren' }).click()
  await dialog.getByRole('button', { name: 'Endgültig löschen' }).click()
  await expect(page.getByText('Deine Sammlung ist noch leer')).toBeVisible()
  await page
    .getByLabel('Backup-Datei')
    .setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: backup })
  await page.getByRole('button', { name: /Offline-Test QR Code/ }).click()
  await expect(dialog.locator('.payload-text')).toHaveJSProperty('textContent', exact)
})
