import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixture'

const BLACK = '000000ff'

test('palet: düzenle, aralık seç, sırala, yükle ve kaydet', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(8, 'Indexed')
  const swatches = page.locator('.palette button')
  const panel = page.getByRole('region', { name: 'Palet' })
  await swatches.nth(0).click()
  await pad.drag(8, [[0, 0], [7, 0]])

  // Düzenleme açıkken rengi değiştirmek indexed çizimi de değiştirir ve tek adımda geri alınır.
  await panel.getByRole('button', { name: 'Palet Rengini Düzenle' }).click()
  const hex = page.locator('.hex-field')
  await hex.fill('#ff0080')
  await hex.press('Enter')
  await expect(swatches.nth(0)).toHaveAccessibleName('#ff0080')
  let file = await pad.saved('a.aseprite')
  expect(file.sprite.colorMode).toBe('indexed')
  expect(file.at(3, 0)).toBe('ff0080ff')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(swatches.nth(0)).toHaveAccessibleName('#14151a')
  await panel.getByRole('button', { name: 'Palet Rengini Düzenle' }).click()

  const count = await swatches.count()
  await swatches.nth(1).click()
  await swatches.nth(3).click({ modifiers: ['Shift'] })
  await expect(page.locator('.palette button[aria-pressed="true"]')).toHaveCount(3)
  await pad.screenshot('palet')
  await panel.getByRole('button', { name: 'Seçili Renkleri Sil' }).click()
  await expect(swatches).toHaveCount(count - 3)

  writeFileSync(join(pad.folder, 'üç.hex'), 'ff0000\n00ff00\n101010\n')
  await pad.answerDialogs({ open: [join(pad.folder, 'üç.hex')] })
  await panel.getByRole('button', { name: 'Palet Yükle' }).click()
  await expect(swatches).toHaveCount(3)
  file = await pad.saved('a.aseprite')
  expect(file.at(3, 0)).toBe('101010ff')

  const saved = join(pad.folder, 'üç.gpl')
  await pad.answerDialogs({ save: saved })
  await pad.menu(['Sprite', 'Palet', 'Paleti Dosyaya Kaydet…'])
  await expect.poll(() => { try { return readFileSync(saved, 'utf8') } catch { return '' } }).toContain('255   0   0\tff0000')

  // Rengi sürükleyerek taşımak çizimin görünüşünü değiştirmez.
  await swatches.nth(2).dragTo(swatches.nth(0), { targetPosition: { x: 2, y: 10 } })
  await expect(swatches.nth(0)).toHaveAccessibleName('#101010')
  expect((await pad.saved('a.aseprite')).at(3, 0)).toBe('101010ff')
})

test('hazır palet saklanır, seçilir ve ayarlardan silinir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(8)
  const dialog = page.getByRole('dialog')
  await pad.menu(['Sprite', 'Palet', 'Hazır Paletler…'])
  await dialog.getByLabel('Palet').selectOption('Game Boy')
  await dialog.getByRole('button', { name: 'Uygula' }).click()
  await expect(page.locator('.palette button')).toHaveCount(4)
  await pad.menu(['Sprite', 'Palet', 'Hazır Palet Olarak Sakla…'])
  await dialog.getByLabel('Ad').fill('Yeşiller')
  await dialog.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.locator('.toast')).toHaveText(/hazır paletlere eklendi/)

  await page.keyboard.press('ControlOrMeta+,')
  await dialog.getByRole('button', { name: 'Renk ve palet' }).click()
  await dialog.getByLabel('Yeni sprite’ların paleti').selectOption('Yeşiller')
  await pad.screenshot('ayarlar-palet')
  await page.keyboard.press('Escape')
  await pad.newSprite(16)
  await expect(page.locator('.palette button')).toHaveCount(4)

  await page.keyboard.press('ControlOrMeta+,')
  await dialog.getByRole('button', { name: 'Renk ve palet' }).click()
  await dialog.getByRole('button', { name: 'Yeşiller paletini sil' }).click()
  await expect(dialog.getByText('Henüz yok.')).toBeVisible()
})

test('renk geçişi, renk modu ve dithering', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(32)
  await page.keyboard.press('Shift+G')
  await pad.drag(32, [[0, 16], [31, 16]])
  let file = await pad.saved('g.png')
  expect(file.at(0, 5)).toBe(BLACK)
  expect(file.at(31, 5)).toBe('ffffffff')
  expect(file.at(16, 0)).toMatch(/^8[0-9a-f]8[0-9a-f]8[0-9a-f]ff$/)

  await pad.menu(['Sprite', 'Renk Modu…'])
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Renk modu').getByRole('radio', { name: 'Indexed' }).click()
  await dialog.getByLabel('Renk sayısı').fill('4')
  await dialog.getByLabel('Dithering').selectOption('Bayer 4×4')
  await pad.screenshot('renk-modu')
  await dialog.getByRole('button', { name: 'Uygula' }).click()
  await expect(page.locator('.palette button')).toHaveCount(4)
  await expect(page.locator('.status-bar')).toContainText('Indexed')
  file = await pad.saved('g.aseprite')
  const colors = new Set(Array.from({ length: 32 * 8 }, (_, i) => file.at(i % 32, Math.floor(i / 32))))
  expect(colors.size).toBe(4)
})

test('renk değiştirme: komut ve araç', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(8)
  await pad.drag(8, [[0, 1], [7, 1]])
  await page.keyboard.press('x')
  await page.keyboard.press('k')
  await pad.drag(8, [[2, 1], [4, 1], [4, 5]])
  let file = await pad.saved()
  expect([1, 2, 4, 5].map((x) => file.at(x, 1))).toEqual([BLACK, 'ffffffff', 'ffffffff', BLACK])
  expect(file.at(4, 3)).toBe('-')

  await page.keyboard.press('Shift+R')
  await page.getByRole('dialog').getByRole('button', { name: 'Uygula' }).click()
  file = await pad.saved()
  expect([2, 5].map((x) => file.at(x, 1))).toEqual([BLACK, BLACK])
})

test('Shading Ink rengi geçişte kaydırır, döngü kare üretir', async ({ pad }) => {
  const { page } = pad
  writeFileSync(join(pad.folder, 'r.hex'), '200000\n800000\nff0000\n')
  await pad.newSprite(8)
  await pad.answerDialogs({ open: [join(pad.folder, 'r.hex')] })
  await page.getByRole('button', { name: 'Palet Yükle' }).click()
  const swatches = page.locator('.palette button')
  await expect(swatches).toHaveCount(3)
  await swatches.nth(1).click()
  await pad.drag(8, [[0, 0], [7, 0]])

  await page.getByLabel('Mürekkep').selectOption('Shading')
  await pad.drag(8, [[1, 0]])
  await expect(page.locator('.toast')).toHaveText(/en az iki renk/)
  await swatches.nth(0).click()
  await swatches.nth(2).click({ modifiers: ['Shift'] })
  await page.getByRole('button', { name: 'Seçili palet renklerini kullan' }).click()
  await pad.drag(8, [[1, 0]])
  await pad.drag(8, [[3, 0]], 'right')
  await pad.drag(8, [[5, 5]])
  await pad.screenshot('shading')
  const file = await pad.saved()
  expect([0, 1, 3].map((x) => file.at(x, 0))).toEqual(['800000ff', 'ff0000ff', '200000ff'])
  expect(file.at(5, 5)).toBe('-')

  await pad.menu(['Sprite', 'Palet', 'Renk Döngüsü…'])
  await page.getByRole('dialog').getByRole('button', { name: 'Uygula' }).click()
  await expect.poll(async () => (await pad.saved('d.aseprite')).sprite.frames.length).toBe(3)
  expect((await pad.saved('d.aseprite', 1)).at(0, 0)).toBe('ff0000ff')
  expect((await pad.saved('d.aseprite', 2)).at(0, 0)).toBe('200000ff')
})
