import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import bwip from 'bwip-js/node'
import sharp from 'sharp'

interface CameraProbe {
  tracks: MediaStreamTrack[]
  grant?: () => void
  torch: boolean
  showCode: boolean
  deviceIds: string[]
}
declare global {
  interface Window {
    scannerProbe: CameraProbe
  }
}

async function mockCamera(
  page: Page,
  options: { delayed?: boolean; fixture?: boolean; waitForCode?: boolean } = {},
) {
  const hasCapture = await page.evaluate(
    () => typeof HTMLCanvasElement.prototype.captureStream === 'function',
  )
  test.skip(
    !hasCapture,
    'Diese Browser-Laufzeit unterstützt keine synthetischen MediaStream-Kamerabilder.',
  )
  const png = options.fixture
    ? (await readFile(new URL('./scanner-fixtures/personal.png', import.meta.url))).toString(
        'base64',
      )
    : ''
  await page.addInitScript(
    ({ delayed, png, waitForCode }) => {
      const probe: CameraProbe = { tracks: [], torch: false, showCode: !waitForCode, deviceIds: [] }
      window.scannerProbe = probe
      Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', {
        value: async () => [
          { kind: 'videoinput', deviceId: 'rear', label: 'Rückkamera' },
          { kind: 'videoinput', deviceId: 'front', label: 'Frontkamera' },
        ],
      })
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async (constraints: MediaStreamConstraints) => {
          if (delayed)
            await new Promise<void>((done) => {
              probe.grant = done
            })
          const canvas = document.createElement('canvas')
          canvas.width = 640
          canvas.height = 480
          const ctx = canvas.getContext('2d')!
          const image = new Image()
          if (png) {
            image.src = 'data:image/png;base64,' + png
            await image.decode()
          }
          const paint = () => {
            ctx.fillStyle = '#fff'
            ctx.fillRect(0, 0, 640, 480)
            if (png && probe.showCode) ctx.drawImage(image, 180, 90)
          }
          paint()
          const media = canvas.captureStream(12)
          const track = media.getVideoTracks()[0]
          const device = typeof constraints.video === 'object' && constraints.video.deviceId
          const id = typeof device === 'object' && 'exact' in device ? String(device.exact) : 'rear'
          probe.deviceIds.push(id)
          Object.defineProperties(track, {
            getSettings: { value: () => ({ deviceId: id }) },
            getCapabilities: { value: () => ({ torch: true }) },
            applyConstraints: {
              value: async (value: { advanced: { torch: boolean }[] }) => {
                probe.torch = value.advanced[0].torch
              },
            },
          })
          probe.tracks.push(track)
          const timer = setInterval(() => {
            if (track.readyState === 'ended') clearInterval(timer)
            else paint()
          }, 70)
          return media
        },
      })
    },
    { delayed: options.delayed, png, waitForCode: options.waitForCode },
  )
}

const states = (page: Page) =>
  page.evaluate(() => window.scannerProbe.tracks.map((track) => track.readyState))
const route = (page: Page, name: string) =>
  page.evaluate((name) => {
    location.hash = name
  }, name)

test('reports a denied camera and keeps image import available', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          throw new DOMException('', 'NotAllowedError')
        },
      },
    }),
  )
  await page.goto('/#scan')
  await page.getByRole('button', { name: 'Kamera starten' }).click()
  await expect(page.getByText(/Kamerazugriff verweigert/)).toBeVisible()
  await page.getByLabel('Barcode-Bild wählen').setInputFiles('tests/scanner-fixtures/url.png')
  await expect(page.locator('pre.payload-text')).toHaveText(
    'https://example.org/test-only?item=0012',
  )
  await expect(page).toHaveURL(/#scan$/)
})

test('releases the previous camera on switch and every camera on navigation', async ({ page }) => {
  await mockCamera(page)
  await page.goto('/#scan')
  await page.getByRole('button', { name: 'Kamera starten' }).click()
  await page.getByText('Scan-Optionen', { exact: true }).click()
  await page.getByRole('button', { name: 'Licht einschalten' }).click()
  expect(await page.evaluate(() => window.scannerProbe.torch)).toBe(true)
  await page.locator('.scan-tools').getByRole('combobox').selectOption('front')
  await expect.poll(() => states(page)).toEqual(['ended', 'live'])
  await route(page, 'collection')
  await expect.poll(() => states(page)).toEqual(['ended', 'ended'])
})

test('stops tracks granted after leaving a pending permission prompt', async ({ page }) => {
  await mockCamera(page, { delayed: true })
  await page.goto('/#scan')
  await page.getByRole('button', { name: 'Kamera starten' }).click()
  await expect(page.getByRole('button', { name: 'Abbrechen', exact: true })).toBeVisible()
  await route(page, 'collection')
  await expect(page.getByRole('button', { name: 'Abbrechen', exact: true })).toHaveCount(0)
  await page.evaluate(() => window.scannerProbe.grant?.())
  await expect.poll(() => states(page)).toEqual(['ended'])
})

test('decodes the independent QR through live camera frames and stops after detection', async ({
  page,
}) => {
  await mockCamera(page, { fixture: true })
  await page.goto('/#scan')
  await page.getByRole('button', { name: 'Kamera starten' }).click()
  await expect(page.locator('pre.payload-text')).toBeVisible()
  expect(await page.locator('pre.payload-text').textContent()).toBe('  00072\nGrüezi 🌍\t ')
  await expect.poll(() => states(page)).toEqual(['ended'])
  await expect(page.getByRole('button', { name: 'Kamera starten' })).toHaveCount(0)
  for (let count = 2; count <= 3; count++) {
    await page.getByRole('button', { name: 'Nächster Scan' }).click()
    await expect.poll(() => states(page)).toEqual(Array<string>(count).fill('ended'))
    await expect(page.locator('pre.payload-text')).toHaveText('00072 Grüezi 🌍')
  }
})

test('handles malformed imports and reports no result for a blank image', async ({ page }) => {
  await page.goto('/#scan')
  const input = page.getByLabel('Barcode-Bild wählen')
  await input.setInputFiles({
    name: 'bad.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<svg width="100" height="100"></svg>'),
  })
  await expect(page.getByText(/beschädigt oder sein Format/)).toBeVisible()
  const blank = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 120
    canvas.height = 120
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await input.setInputFiles({
    name: 'blank.png',
    mimeType: 'image/png',
    buffer: Buffer.from(blank, 'base64'),
  })
  await expect(page.getByText(/Kein lesbarer Code gefunden/)).toBeVisible()
})

test('imports a dense 500-character Code 128 from its production PNG export', async ({ page }) => {
  const content = 'S5ZKP'.repeat(100)
  await page.goto('/#create')
  await page.getByRole('button', { name: 'Optionen' }).click()
  await page.getByLabel('Codeformat').selectOption('code128')
  await page.getByLabel('Text oder Zahlen').fill(content)
  await page.getByRole('button', { name: 'Exportieren' }).click()
  const [asset] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'PNG', exact: true }).click(),
  ])
  const file = await asset.path()
  expect(file).toBeTruthy()
  await route(page, 'scan')
  await page.getByLabel('Barcode-Bild wählen').setInputFiles({
    name: 'panorama.png',
    mimeType: 'image/png',
    buffer: await readFile(file!),
  })
  await expect(page.locator('pre.payload-text')).toHaveText(content)
})

test('imports actual image files on drop and paste without navigating', async ({ page }) => {
  await page.goto('/#scan')
  await page.locator('.scan-import').waitFor()
  for (const [eventName, fixture, expected] of [
    ['drop', 'url', 'https://example.org/test-only?item=0012'],
    ['paste', 'personal', '  00072\nGrüezi 🌍\t '],
  ] as const) {
    if (eventName === 'paste') await page.getByRole('button', { name: 'Nächster Scan' }).click()
    const bytes = Array.from(
      await readFile(new URL('./scanner-fixtures/' + fixture + '.png', import.meta.url)),
    )
    await page.evaluate(
      ({ bytes, eventName }) => {
        const file = new File([new Uint8Array(bytes)], 'scan.png', { type: 'image/png' })
        const transfer = new DataTransfer()
        transfer.items.add(file)
        const event = new Event(eventName, { bubbles: true, cancelable: true })
        Object.defineProperty(event, eventName === 'drop' ? 'dataTransfer' : 'clipboardData', {
          value: transfer,
        })
        document.querySelector('.scan-import')!.dispatchEvent(event)
      },
      { bytes, eventName },
    )
    await expect.poll(() => page.locator('pre.payload-text').last().textContent()).toBe(expected)
    await expect(page).toHaveURL(/#scan$/)
  }
})

test('explains a missing camera API even on a secure origin', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined }),
  )
  await page.goto('/#scan')
  await page.getByRole('button', { name: 'Kamera starten' }).click()
  await expect(page.getByText(/Dieser Browser stellt keine Kamerafunktion bereit/)).toBeVisible()
})

test('shows all 72 digits, all four primary actions, and verified QR on a 320 × 568 screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const text = '00123456789'.repeat(6) + '000017'
  expect(text.length).toBe(72)
  const image = await bwip.toBuffer({
    bcid: 'qrcode',
    text,
    scale: 4,
    padding: 16,
    backgroundcolor: 'ffffff',
  })
  await page.goto('/#scan')
  const input = page.getByLabel('Barcode-Bild wählen')
  await input.setInputFiles({ name: 'numeric.png', mimeType: 'image/png', buffer: image })
  const card = page.locator('.result')
  const content = card.locator('.payload-text')
  await expect(content).toHaveText(text)
  await expect(card.getByRole('heading')).toBeFocused()
  const visible = await content.evaluate((e) => {
    const box = e.getBoundingClientRect()
    return (
      box.top >= 0 &&
      box.bottom <= innerHeight &&
      e.scrollHeight <= e.clientHeight &&
      e.scrollWidth <= e.clientWidth
    )
  })
  expect(visible).toBe(true)
  for (const name of ['Kopieren', 'Nächster Scan', 'Als QR zeigen', 'Mehr']) {
    await expect(card.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
  }
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await expect(page.getByRole('button', { name: 'Kamera starten' })).toHaveCount(0)
  await expect(card.getByText('Technische Details')).toHaveCount(0)
  await card.getByRole('button', { name: 'Als QR zeigen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Als QR zeigen' })
  await expect(dialog.getByAltText('Erzeugtes Code-Symbol')).toBeVisible()
  const shown = await page.screenshot()
  await page.keyboard.press('Escape')
  await card.getByRole('button', { name: 'Nächster Scan' }).click()
  await input.setInputFiles({ name: 'verified.png', mimeType: 'image/png', buffer: shown })
  await expect(content).toHaveText(text)
})

test('pages through both independent codes and keeps an explicit original available for saving', async ({
  page,
}) => {
  const files = await Promise.all(
    ['personal', 'url'].map((name) =>
      readFile(new URL('./scanner-fixtures/' + name + '.png', import.meta.url)),
    ),
  )
  const both = await sharp({
    create: { width: 690, height: 320, channels: 3, background: 'white' },
  })
    .composite(files.map((input, i) => ({ input, left: 30 + i * 340, top: 26 })))
    .png()
    .toBuffer()
  await page.goto('/#scan')
  await page.getByText('Scan-Optionen', { exact: true }).click()
  await page.getByLabel('Originalbild zum späteren Speichern übernehmen').check()
  await page
    .getByLabel('Barcode-Bild wählen')
    .setInputFiles({ name: 'both.png', mimeType: 'image/png', buffer: both })
  await expect(page.locator('.scan-pager')).toContainText('1 / 2')
  const content = page.locator('pre.payload-text')
  const first = await content.textContent()
  await page.getByRole('button', { name: 'Weiterer Code' }).click()
  await expect(page.locator('.scan-pager')).toContainText('2 / 2')
  expect(new Set([first, await content.textContent()])).toEqual(
    new Set(['  00072\nGrüezi 🌍\t ', 'https://example.org/test-only?item=0012']),
  )
  await page.getByRole('button', { name: 'Vorheriger Code' }).click()
  expect(await content.textContent()).toBe(first)
  await page.getByRole('button', { name: 'Mehr' }).click()
  await expect(page.getByText('Technische Details', { exact: true })).toBeVisible()
  await expect(page.getByText('Format umwandeln', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByText('Das ausgewählte Originalbild wird mitgespeichert.')).toBeVisible()
})

test('gates the immediate QR for a decoder-only format before allowing a text variant', async ({
  page,
}) => {
  const original = await bwip.toBuffer({
    bcid: 'rationalizedCodabar',
    text: 'A000721234B',
    scale: 4,
    padding: 16,
    backgroundcolor: 'ffffff',
  })
  await page.goto('/#scan')
  await page
    .getByLabel('Barcode-Bild wählen')
    .setInputFiles({ name: 'other.png', mimeType: 'image/png', buffer: original })
  await page.getByRole('button', { name: 'Als QR zeigen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Als QR zeigen' })
  const optIn = dialog.getByRole('button', { name: 'Textvariante trotzdem zeigen' })
  await expect(optIn).toBeVisible()
  await expect(dialog.getByAltText('Erzeugtes Code-Symbol')).toHaveCount(0)
  await optIn.click()
  await expect(dialog.getByAltText('Erzeugtes Code-Symbol')).toBeVisible()
  await expect(dialog.getByText(/Originaldaten nicht vollständig bestätigt/)).toBeVisible()
})

for (const [name, fixture] of [
  ['GS1', 'zint-gs1.png'],
  ['ECI', 'segno-eci-qr.png'],
] as const) {
  test('re-checks ' + name + ' during the quick QR action', async ({ page }) => {
    await page.goto('/#scan')
    await page.getByLabel('Barcode-Bild wählen').setInputFiles('tests/fixtures/engine/' + fixture)
    const text = await page.locator('pre.payload-text').textContent()
    await page.getByRole('button', { name: 'Als QR zeigen' }).click()
    const dialog = page.getByRole('dialog', { name: 'Als QR zeigen' })
    await expect(dialog.getByAltText('Erzeugtes Code-Symbol')).toBeVisible()
    const presented = await dialog.getByAltText('Erzeugtes Code-Symbol').screenshot()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Nächster Scan' }).click()
    await page
      .getByLabel('Barcode-Bild wählen')
      .setInputFiles({ name: 'checked-qr.png', mimeType: 'image/png', buffer: presented })
    expect(await page.locator('pre.payload-text').textContent()).toBe(text)
    await page.getByRole('button', { name: 'Mehr' }).click()
    await page.getByText('Technische Details', { exact: true }).click()
    if (name === 'GS1') await expect(page.getByText('GS1 erkannt', { exact: true })).toBeVisible()
    else await expect(page.getByText('ECI-Datenstrom · Base64', { exact: true })).toBeVisible()
  })
}

test('discards a late camera grant after settings opened and closed while waiting', async ({
  page,
}) => {
  await mockCamera(page, { delayed: true })
  await page.goto('/#scan')
  await page.getByRole('button', { name: 'Kamera starten' }).click()
  await expect(page.getByRole('button', { name: 'Abbrechen', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Geräteeinstellungen öffnen' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Kamera starten' })).toBeVisible()
  await page.evaluate(() => window.scannerProbe.grant?.())
  await expect.poll(() => states(page)).toEqual(['ended'])
  await expect(page.getByRole('button', { name: 'Stoppen' })).toHaveCount(0)
})

test('continues on the chosen front camera after a successful live capture', async ({ page }) => {
  await mockCamera(page, { fixture: true, waitForCode: true })
  await page.goto('/#scan')
  await page.getByRole('button', { name: 'Kamera starten' }).click()
  await page.getByText('Scan-Optionen', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Kamera auswählen' }).selectOption('front')
  await expect.poll(() => states(page)).toEqual(['ended', 'live'])
  await page.evaluate(() => {
    window.scannerProbe.showCode = true
  })
  await expect(page.locator('pre.payload-text')).toBeVisible()
  await expect.poll(() => states(page)).toEqual(['ended', 'ended'])
  await page.getByRole('button', { name: 'Nächster Scan' }).click()
  await expect.poll(() => states(page)).toEqual(['ended', 'ended', 'ended'])
  expect(await page.evaluate(() => window.scannerProbe.deviceIds)).toEqual([
    'rear',
    'front',
    'front',
  ])
})
