import { expect, test } from '@playwright/test'
import sharp from 'sharp'

interface ClipboardProbe {
  text: string
  denied: boolean
  writes: number
}
declare global {
  interface Window {
    codeDockClipboardProbe: ClipboardProbe
  }
}

test('direct transfer preserves CRLF and exact bytes through an edit, copy and denied-copy fallback', async ({
  page,
  context,
  baseURL,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Diese Berechtigungsprüfung verwendet das Chromium-Berechtigungsmodell.',
  )
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(baseURL!).origin,
  })
  await page.addInitScript(() => {
    const probe: ClipboardProbe = { text: '', writes: 0, denied: false }
    window.codeDockClipboardProbe = probe
    // Exercise the application-facing Clipboard API without touching the OS clipboard.
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          if (probe.denied) throw new DOMException('', 'NotAllowedError')
          probe.text = text
          probe.writes++
        },
      },
    })
  })
  await page.goto('/#transfer')
  expect(
    await page.evaluate(
      async () =>
        (await navigator.permissions.query({ name: 'clipboard-write' as PermissionName })).state,
    ),
  ).toBe('granted')
  const original = '  00058\r\nGrüezi 🌍\r\nZeile 3\n\t '
  const expected = original + '!'
  const area = page.getByLabel('Text oder Zahlen')
  await area.focus()
  await area.evaluate((element, text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  }, original)
  await expect(area).toHaveValue(original.replaceAll('\r\n', '\n'))
  await area.press('Control+End')
  await page.keyboard.insertText('!')
  const byteCount = Buffer.byteLength(expected)
  await expect(page.locator('.counts')).toContainText(byteCount + ' Bytes')

  // Capture the rendered transfer symbol, then feed only its pixels into the receive flow.
  const png = await page.getByAltText('Erzeugtes Code-Symbol').screenshot()
  await page.getByRole('link', { name: 'Scannen', exact: true }).click()
  await page
    .getByLabel('Barcode-Bild wählen')
    .setInputFiles({ name: 'transfer.png', mimeType: 'image/png', buffer: png })
  const result = page.locator('.result')
  await expect(result).toBeVisible()
  expect(await result.locator('pre.payload-text').textContent()).toBe(expected)
  await result.getByRole('button', { name: 'Mehr' }).click()
  await result.getByText('Technische Details', { exact: true }).click()
  await expect(
    result
      .locator('dt')
      .filter({ hasText: /^Rohbytes · Base64$/ })
      .locator('+ dd'),
  ).toHaveText(Buffer.from(expected).toString('base64'))
  await result.getByRole('button', { name: 'Kopieren' }).click()
  await expect(result.getByRole('button', { name: 'Kopiert', exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.codeDockClipboardProbe)).toEqual({
    text: expected,
    writes: 1,
    denied: false,
  })
  await page.evaluate(() => {
    window.codeDockClipboardProbe.denied = true
  })
  await result.getByRole('button', { name: 'Kopiert', exact: true }).click()
  await expect(result.getByRole('status')).toContainText('Markiere den Inhalt und kopiere ihn manuell')
  expect(await page.evaluate(() => window.codeDockClipboardProbe.writes)).toBe(1)
  await expect(page).toHaveURL(/#scan$/)
})

test.describe('phone-sized keyboard interaction', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('bottom navigation reaches Create and its complete fullscreen QR decodes directly from the viewport', async ({
    page,
  }) => {
    const text = '0012\nGrüezi! 🧀'
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'Hauptnavigation' })
    const create = nav.getByRole('link', { name: 'Erstellen' })
    await nav.getByRole('link', { name: 'Scannen' }).focus()
    await page.keyboard.press('Tab')
    await expect(create).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Code erstellen', level: 1 })).toBeFocused()
    const input = page.getByLabel('Text oder Zahlen')
    await input.fill(text)
    const show = page.getByRole('button', { name: 'Vollbild' })
    await expect(show).toBeEnabled()
    await input.press('Tab')
    await expect(show).toBeFocused()
    await show.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Code im Vollbild' })
    await expect(dialog).toBeVisible()
    const symbol = dialog.getByAltText('Erzeugtes Code-Symbol')
    await expect(symbol).toBeVisible()
    const visible = await symbol.evaluate((img) => {
      const r = img.getBoundingClientRect()
      const d = img.closest('dialog')!.getBoundingClientRect()
      return {
        full:
          r.left >= Math.max(0, d.left) &&
          r.top >= Math.max(0, d.top) &&
          r.right <= Math.min(innerWidth, d.right) &&
          r.bottom <= Math.min(innerHeight, d.bottom),
        left: Math.ceil(r.left),
        top: Math.ceil(r.top),
        width: Math.floor(r.width),
        height: Math.floor(r.height),
      }
    })
    expect(visible.full).toBe(true)
    expect(visible.width).toBeGreaterThan(220)
    const fullScreen = await page.screenshot()
    // The img element fills a rectangular stage. Measure actual dark modules, not its CSS box.
    const { data, info } = await sharp(fullScreen)
      .extract({ left: visible.left, top: visible.top, width: visible.width, height: visible.height })
      .removeAlpha()
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true })
    let left = info.width,
      top = info.height,
      right = -1,
      bottom = -1
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        if (data[y * info.width + x] > 40) continue
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
    }
    const inkWidth = right - left + 1
    expect(inkWidth).toBeGreaterThan(200)
    expect(Math.abs(inkWidth - (bottom - top + 1))).toBeLessThanOrEqual(2)
    // The first finder pattern starts with seven dark modules in the top row.
    let run = 0
    while (data[top * info.width + left + run] <= 40 && left + run < info.width) run++
    expect(run).toBeGreaterThan(20)
    const margin = Math.min(left, top, info.width - right - 1, info.height - bottom - 1)
    expect(margin).toBeGreaterThanOrEqual((run / 7) * 4 - 2)
    await expect(dialog.getByRole('button', { name: 'Schliessen' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(show).toBeFocused()
    await page.getByRole('link', { name: 'Scannen', exact: true }).click()
    await page
      .getByLabel('Barcode-Bild wählen')
      .setInputFiles({ name: 'fullscreen.png', mimeType: 'image/png', buffer: fullScreen })
    await expect(page.getByRole('heading', { name: /Gelesene Codes/ })).toBeFocused()
    expect(await page.locator('pre.payload-text').textContent()).toBe(text)
  })

  test('device settings support keyboard operation, Escape and focus restoration', async ({ page }) => {
    await page.goto('/')
    const open = page.getByRole('button', { name: 'Geräteeinstellungen öffnen' })
    await open.focus()
    await open.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Geräteeinstellungen' })
    await expect(dialog.getByRole('button', { name: 'Schliessen' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name: 'Farbschema System' })).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    const dark = dialog.getByRole('button', { name: 'Farbschema Dunkel' })
    await expect(dark).toBeFocused()
    await dark.press('Space')
    await expect(dark).toHaveAttribute('aria-pressed', 'true')
    await dark.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(open).toBeFocused()
  })
})
