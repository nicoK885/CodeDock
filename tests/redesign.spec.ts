import { expect, test } from '@playwright/test'
import bwip from 'bwip-js/node'

const sizes = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1366, height: 768 },
]
const numeric = '000012345678'.repeat(6)
const mixed = '0aZ7-9Bc2_Wx'.repeat(6)

for (const viewport of sizes) {
  test.describe(`${viewport.width} × ${viewport.height}`, () => {
    const mobile = viewport.width < 1000
    test.use({ viewport, hasTouch: mobile })
    test('default destination, legacy links, live preview and compact options', async ({ page }) => {
      await page.goto('/')
      const nav = page.getByRole('navigation', { name: 'Hauptnavigation' })
      await expect(nav.getByRole('link')).toHaveText(['Scannen', 'Erstellen', 'Sammlung'])
      await expect(nav.locator('[aria-current="page"]')).toHaveText(mobile ? 'Scannen' : 'Erstellen')
      await page.goto('/#home')
      await expect(nav.locator('[aria-current="page"]')).toHaveText(mobile ? 'Scannen' : 'Erstellen')
      await page.goto('/#transfer')
      await expect(nav.locator('[aria-current="page"]')).toHaveText('Erstellen')
      const text = page.getByLabel('Text oder Zahlen')
      await expect(text).toBeVisible()
      await expect(page.locator('main textarea:visible')).toHaveCount(1)
      await expect(page.locator('main select:visible')).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Vollbild', exact: true })).toBeDisabled()
      await text.fill(mixed)
      const preview = page.getByAltText('Erzeugtes Code-Symbol')
      await expect(preview).toBeVisible()
      const geometry = await page.evaluate(() => {
        const field = document.querySelector('#payload')!.getBoundingClientRect()
        const proof = document.querySelector('.create-print-stage')!.getBoundingClientRect()
        return {
          width: document.documentElement.scrollWidth,
          fieldRight: field.right,
          proofLeft: proof.left,
        }
      })
      expect(geometry.width).toBe(viewport.width)
      if (!mobile) expect(geometry.fieldRight).toBeLessThan(geometry.proofLeft)
      await page.getByRole('button', { name: 'Optionen', exact: true }).click()
      await expect(page.getByLabel('Codeformat').locator('option')).toHaveCount(14)
      await nav.getByRole('link', { name: 'Sammlung' }).click()
      await expect(page.getByText('Deine Sammlung ist noch leer')).toBeVisible()
      await expect(page.getByLabel('Sammlung durchsuchen')).toHaveCount(0)
    })

    test('full payload and four actions in the first painted scan result before scrolling', async ({
      page,
    }) => {
      await page.addInitScript(() => {
        let measured = false
        new MutationObserver(() => {
          const card = document.querySelector('.result')
          if (!card) {
            measured = false
            return
          }
          if (measured) return
          measured = true
          const payload = card.querySelector('pre')!
          const buttons = [...card.querySelectorAll<HTMLButtonElement>('.scan-result-actions button')]
          const rect = payload.getBoundingClientRect()
          const measurement = {
            text: payload.textContent,
            scroll: scrollY,
            allText:
              payload.scrollHeight <= payload.clientHeight + 1 &&
              payload.scrollWidth <= payload.clientWidth + 1,
            readable: rect.top >= 0 && rect.bottom <= innerHeight,
            buttons: buttons.map((button) => {
              const box = button.getBoundingClientRect()
              const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
              return {
                name: button.textContent,
                visible:
                  box.left >= 0 &&
                  box.top >= 0 &&
                  box.right <= innerWidth &&
                  box.bottom <= innerHeight &&
                  !!hit &&
                  button.contains(hit),
                height: box.height,
              }
            }),
          }
          document.documentElement.dataset.firstResult = JSON.stringify(measurement)
        }).observe(document, { subtree: true, childList: true })
      })
      await page.goto('/#scan')
      for (const value of [numeric, mixed]) {
        const png = await bwip.toBuffer({ bcid: 'qrcode', text: value, scale: 5, padding: 8 })
        await page
          .getByLabel('Barcode-Bild wählen')
          .setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: png })
        await page.waitForFunction((wanted) => {
          const raw = document.documentElement.dataset.firstResult
          return raw && JSON.parse(raw).text === wanted
        }, value)
        const observed = await page.evaluate(() =>
          JSON.parse(document.documentElement.dataset.firstResult!),
        )
        expect(observed).toMatchObject({ text: value, scroll: 0, allText: true, readable: true })
        expect(observed.buttons.map((b: { name: string }) => b.name)).toEqual([
          'Kopieren',
          'Nächster Scan',
          'Als QR zeigen',
          'Mehr',
        ])
        for (const button of observed.buttons) {
          expect(button.visible, button.name).toBe(true)
          expect(button.height, button.name).toBeGreaterThanOrEqual(44)
        }
        await expect(page.locator('video')).toHaveCount(0)
        await page.getByRole('button', { name: 'Nächster Scan' }).click()
      }
    })
  })
}

test('light, dark and system colours survive relaunch and respond to the OS', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/#collection')
  const colour = () => page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor)
  const systemDark = await colour()
  const settings = page.getByRole('button', { name: 'Geräteeinstellungen öffnen' })
  await settings.click()
  await page.getByRole('button', { name: 'Farbschema Hell' }).click()
  const light = await colour()
  expect(light).not.toBe(systemDark)
  await page.reload()
  expect(await colour()).toBe(light)
  await settings.click()
  await page.getByRole('button', { name: 'Farbschema Dunkel' }).click()
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await colour()).toBe(systemDark)
  await page.getByRole('button', { name: 'Farbschema System' }).click()
  expect(await colour()).toBe(light)
})
