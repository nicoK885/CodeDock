import { test, expect, webkit, type Page } from '@playwright/test'
import { resolve } from 'node:path'
const base = 'http://127.0.0.1:14188/'
const fixture = (name: string) => resolve('tests/scanner-fixtures', name)
async function saveCode(page: Page, name: string) {
  const dialog = page.getByRole('dialog').last()
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).not.toBeVisible()
}
test('creator, collection, favorites, edit, fullscreen and confirmed deletion', async ({ page }) => {
  await page.goto('/#create')
  await page.getByLabel('Text oder Zahlen').fill(' 001 Zürich 🌍 ')
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await page.getByText('Einordnen', { exact: true }).click()
  await page.getByLabel('Kategorie', { exact: true }).fill('Reise')
  await page.getByLabel('Tags', { exact: true }).fill('Bahn, Ticket')
  await saveCode(page, 'Mein Reisebeleg')
  await page.goto('/#collection')
  await page.getByRole('button', { name: 'Favorit Mein Reisebeleg' }).click()
  await page.getByRole('button', { name: 'Favoriten', exact: true }).click()
  await page.getByLabel('Sammlung durchsuchen').fill('Ticket')
  await page.getByRole('button', { name: /Mein Reisebeleg QR Code/ }).click()
  await page.getByRole('button', { name: 'Vollbild', exact: true }).click()
  await expect(page.getByRole('dialog').last().getByRole('img')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Bearbeiten' }).click()
  await page.getByText('Code-Inhalt bearbeiten').click()
  await page.getByLabel('Gespeicherter Inhalt').fill(' 00018 Bern ')
  await saveCode(page, 'Beleg Zürich')
  await page.getByRole('button', { name: /Beleg Zürich QR Code/ }).click()
  await expect(page.locator('.payload-text')).toHaveJSProperty('textContent', ' 00018 Bern ')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Löschen Beleg Zürich' }).click()
  await page.getByRole('button', { name: 'Endgültig löschen' }).click()
  await expect(page.getByText('Deine Sammlung ist noch leer')).toBeVisible()
})
test('scan independent reference, inspect ECI, verify conversion and group saved variants', async ({
  page,
}) => {
  await page.goto('/#scan')
  await page.getByLabel('Barcode-Bild wählen').setInputFiles(fixture('personal.png'))
  const results = page.locator('.scan-results')
  await expect(results.locator('.payload-text')).toHaveJSProperty('textContent', '  00072\nGrüezi 🌍\t ')
  await results.getByRole('button', { name: 'Mehr' }).click()
  await results.getByText('Technische Details').click()
  await expect(results.getByText('ECI-Datenstrom · Base64')).toBeVisible()
  await results.getByRole('button', { name: 'Speichern', exact: true }).click()
  await saveCode(page, 'Original')
  await results.getByText('Format umwandeln').click()
  await results.getByLabel('Zielformat').selectOption('aztec')
  await expect(results.getByRole('button', { name: 'Erzeugen und prüfen' })).toBeDisabled()
  await results.getByLabel('Mit diesen Einschränkungen umwandeln').check()
  await results.getByRole('button', { name: 'Erzeugen und prüfen' }).click()
  await expect(results.getByText('Nutzdaten verifiziert')).toBeVisible()
  await results.locator('.conversion-result').getByRole('button', { name: 'Speichern' }).click()
  await saveCode(page, 'Aztec-Variante')
  await page.goto('/#collection')
  await expect(page.getByText('2 zusammengehörige Codes')).toBeVisible()
  await expect(page.getByRole('button', { name: /Aztec-Variante Aztec/ })).toBeVisible()
})
test('GS1 fixture keeps FNC1 across conversion and gates incompatible targets', async ({ page }) => {
  await page.goto('/#scan')
  await page
    .getByLabel('Barcode-Bild wählen')
    .setInputFiles(resolve('tests/fixtures/engine/zint-gs1.png'))
  await page.getByRole('button', { name: 'Mehr' }).click()
  await page.getByText('Format umwandeln').click()
  await page.getByLabel('Zielformat').selectOption('code128')
  await page.getByRole('button', { name: 'Erzeugen und prüfen' }).click()
  await expect(page.getByText('Nutzdaten verifiziert')).toBeVisible()
  await page.getByLabel('Zielformat').selectOption('code39')
  await expect(page.getByRole('button', { name: 'Erzeugen und prüfen' })).toBeDisabled()
  await expect(page.getByText(/GS1.FNC1-Kennzeichnung geht/)).toBeVisible()
})
test('QR transfer in both directions across Windows Chromium and phone-sized WebKit', async ({
  browser,
}) => {
  const phoneBrowser = await webkit.launch()
  const computer = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const mobile = await phoneBrowser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  try {
    const desktop = await computer.newPage(),
      phone = await mobile.newPage()
    for (const [sender, receiver, text] of [
      [desktop, phone, ' 001\nGrüezi 📦\t '],
      [phone, desktop, 'https://example.test/?n=000012\n第二行 '],
    ] as const) {
      await sender.goto(base + '#create')
      await sender.getByLabel('Text oder Zahlen').fill(text)
      await sender.getByRole('button', { name: 'Vollbild' }).click()
      const code = sender.getByRole('dialog').getByRole('img')
      await expect(code).toBeVisible()
      const buffer = await code.screenshot()
      await sender.getByRole('dialog').getByRole('button', { name: 'Schliessen' }).click()
      await receiver.goto(base + '#scan')
      await receiver
        .getByLabel('Barcode-Bild wählen')
        .setInputFiles({ name: 'screen.png', mimeType: 'image/png', buffer })
      await expect(receiver.locator('.payload-text')).toHaveJSProperty('textContent', text)
      await expect(receiver).toHaveURL(base + '#scan')
    }
  } finally {
    await computer.close()
    await phoneBrowser.close()
  }
})
test('website-like text remains inert, and generating or scanning creates no collection entry', async ({
  page,
}) => {
  const outbound: string[] = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) outbound.push(r.url())
  })
  await page.goto('/#create')
  await page.getByLabel('Text oder Zahlen').fill('https://example.test/?a=001')
  await expect(page.getByAltText('Erzeugtes Code-Symbol')).toBeVisible()
  await page.goto('/#scan')
  await page.getByLabel('Barcode-Bild wählen').setInputFiles(fixture('url.png'))
  await expect(page.locator('.payload-text')).toHaveText('https://example.org/test-only?item=0012')
  await expect(page.locator('.scan-results a')).toHaveCount(0)
  await page.goto('/#collection')
  await expect(page.getByText('Deine Sammlung ist noch leer')).toBeVisible()
  expect(outbound).toEqual([])
})
