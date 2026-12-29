import type { Page } from '@playwright/test'
import { expect, test } from './fixture'

const panes = (page: Page) => page.locator('.pane')
const names = (page: Page) => panes(page).evaluateAll((all) => all.map((pane) => pane.getAttribute('aria-label')))
const center = async (page: Page, index: number): Promise<{ x: number; y: number }> => {
  const box = (await panes(page).nth(index).locator('canvas').boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
/** Tuvaldeki siyah piksel sayısı; sprite'ın ince çerçevesi de siyahtır (3-4 bin). */
const black = (page: Page, index: number) => panes(page).nth(index).locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
  const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true })!
  copy.drawImage(canvas, 0, 0)
  return new Uint32Array(copy.getImageData(0, 0, canvas.width, canvas.height).data.buffer).filter((color) => color === 0xff000000).length
})
async function dragTab(page: Page, name: string, onto: number, dx: number, dy: number): Promise<void> {
  const tab = (await page.locator('.tab-name', { hasText: name }).boundingBox())!
  const pane = (await panes(page).nth(onto).boundingBox())!
  await page.mouse.move(tab.x + 10, tab.y + 10)
  await page.mouse.down()
  await page.mouse.move(pane.x + pane.width * dx, pane.y + pane.height * dy, { steps: 6 })
  await expect(page.locator('.panel-drop')).toHaveCount(1)
}

test('iki sayfa yan yana durur, fare birinden ötekine geçince ikisine de çizilir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.newSprite(16)
  // Görünen sayfa Adsız 2; Adsız 1 sağa bırakılır.
  await dragTab(page, 'Adsız 1', 0, 0.9, 0.5)
  await pad.screenshot('sayfa-surukleme')
  await page.mouse.up()
  await expect.poll(() => names(page)).toEqual(['Adsız 2', 'Adsız 1'])

  // Basılı tutup bir tuvalden ötekine tek hareket.
  const [left, right] = [await center(page, 0), await center(page, 1)]
  await page.mouse.move(left.x, left.y)
  await page.mouse.down()
  await page.mouse.move(right.x, right.y, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => black(page, 0)).toBeGreaterThan(10_000)
  await expect.poll(() => black(page, 1)).toBeGreaterThan(10_000)
  await expect(panes(page).nth(1)).toHaveClass(/active/)
  await pad.screenshot('iki-tuvale-cizgi')
  await expect(page.locator('.modified')).toHaveCount(2)
  // Her sayfa kendi adımını geri alır.
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => black(page, 1)).toBeLessThan(5000)
  expect(await black(page, 0)).toBeGreaterThan(10_000)

  // Ayrı ayrı çizerken sayfa seçmek gerekmez; ilk basış çizer.
  await page.mouse.move(left.x, left.y - 60)
  await page.mouse.down()
  await page.mouse.move(left.x + 30, left.y - 60)
  await page.mouse.up()
  await expect(panes(page).nth(0)).toHaveClass(/active/)
  const before = await black(page, 1)
  await page.mouse.click(right.x - 60, right.y - 60)
  await expect.poll(() => black(page, 1)).toBeGreaterThan(before)

  // Ayar kapalıysa çizgi yandakine geçmez.
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Fare ve kalem', exact: true }).click()
  await dialog.getByLabel('Çizgi yandaki tuvale geçince orada devam etsin').uncheck()
  await page.keyboard.press('Escape')
  await page.mouse.move(left.x, left.y + 60)
  await page.mouse.down()
  await page.mouse.move(right.x, right.y + 60, { steps: 5 })
  await page.mouse.up()
  await expect(panes(page).nth(0)).toHaveClass(/active/)
  await expect(page.locator('.tab.active')).toContainText('Adsız 2')
})

test('sayfalar alt alta konur, yer değiştirir, hepsi dizilir ve tek tuvale dönülür', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.newSprite(16)
  // Görünen sayfanın kendisi alta çekilince yerine öteki gelir.
  await dragTab(page, 'Adsız 2', 0, 0.5, 0.9)
  await page.mouse.up()
  await expect.poll(() => names(page)).toEqual(['Adsız 1', 'Adsız 2'])
  await expect(page.locator('.split')).toHaveClass(/column/)
  await pad.screenshot('alt-alta')
  // Ortasına bırakınca yer değiştirirler.
  await dragTab(page, 'Adsız 2', 0, 0.5, 0.5)
  await page.mouse.up()
  await expect.poll(() => names(page)).toEqual(['Adsız 2', 'Adsız 1'])
  // Bölmenin adından tutup yana almak
  const header = (await panes(page).nth(0).locator('header span').boundingBox())!
  const other = (await panes(page).nth(1).boundingBox())!
  await page.mouse.move(header.x + 5, header.y + 5)
  await page.mouse.down()
  await page.mouse.move(other.x + other.width * 0.95, other.y + other.height * 0.5, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => names(page)).toEqual(['Adsız 1', 'Adsız 2'])
  await expect(page.locator('.split')).toHaveClass(/row/)

  await pad.newSprite(16)
  await pad.menu(['Görünüm', 'Tuvali Böl', 'Bütün Sayfaları Yan Yana Göster'])
  await expect.poll(async () => (await names(page)).toSorted()).toEqual(['Adsız 1', 'Adsız 2', 'Adsız 3'])
  await pad.screenshot('uc-sayfa')
  await pad.menu(['Görünüm', 'Tuvali Böl', 'Tek Tuvale Dön'])
  await expect(panes(page)).toHaveCount(1)
  // Sağ tık menüsü
  await page.locator('.tab', { hasText: 'Adsız 1' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Sağa yan yana koy' }).click()
  await expect.poll(() => names(page)).toEqual(['Adsız 3', 'Adsız 1'])
  // Sekmeler yine kendi aralarında da yer değiştirir.
  const [first, last] = [(await page.locator('.tab').first().boundingBox())!, (await page.locator('.tab').last().boundingBox())!]
  await page.mouse.move(first.x + 10, first.y + 10)
  await page.mouse.down()
  await page.mouse.move(last.x + last.width - 4, last.y + 10, { steps: 5 })
  await page.mouse.up()
  await expect(page.locator('.tab-name')).toHaveText(['Adsız 2', 'Adsız 3', 'Adsız 1'])
})
