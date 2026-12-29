import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { celLayers, createSprite, drawOnCel, getCel } from '../../src/core/sprite'
import { renderColors } from '../../src/core/render'
import { encodePng } from '../../src/io/png'
import { expect, test } from './fixture'

const BLACK = '000000ff'

test('eğri ve çokgen tıklamalarla çizilir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await page.keyboard.press('Shift+L')
  await pad.drag(16, [[1, 2], [14, 2]])
  await pad.drag(16, [[1, 12]])
  await pad.drag(16, [[14, 12]])
  let file = await pad.saved()
  expect([file.at(1, 2), file.at(14, 2)]).toEqual([BLACK, BLACK])
  expect(file.at(7, 2)).toBe('-')
  expect([8, 9, 10].some((y) => file.at(7, y) === BLACK)).toBe(true)

  await page.keyboard.press('ControlOrMeta+z')
  await page.getByRole('button', { name: 'Çokgen', exact: false }).click()
  for (const point of [[2, 2], [13, 2], [13, 13]] as [number, number][]) await pad.drag(16, [point])
  await page.keyboard.press('Enter')
  file = await pad.saved()
  expect([file.at(12, 4), file.at(4, 12)]).toEqual([BLACK, '-'])
})

test('simetri ve döşeme düğmelerle açılır, eksen taşınır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await page.getByRole('button', { name: 'Sağ–Sol Simetri' }).click()
  await page.getByRole('button', { name: 'Üst–Alt Simetri' }).click()
  await pad.drag(16, [[1, 1], [4, 3]])
  await pad.screenshot('simetri')
  let file = await pad.saved()
  expect([file.at(1, 1), file.at(14, 1), file.at(1, 14), file.at(14, 14)]).toEqual([BLACK, BLACK, BLACK, BLACK])
  await page.getByRole('button', { name: 'Sağ–Sol Simetri' }).click()
  await page.getByRole('button', { name: 'Üst–Alt Simetri' }).click()

  await pad.menu(['Görünüm', 'Yatay Döşeme'])
  await pad.menu(['Görünüm', 'Dikey Döşeme'])
  await expect.poll(async () => (await pad.menu(['Görünüm', 'Yatay Döşeme'], 'read'))?.checked).toBe(true)
  await page.keyboard.press('ControlOrMeta+-')
  await page.keyboard.press('ControlOrMeta+-')
  await pad.drag(16, [[13, 8], [18, 8]])
  await pad.screenshot('doseme')
  file = await pad.saved()
  expect([13, 15, 0, 2, 3].map((x) => file.at(x, 8))).toEqual([BLACK, BLACK, BLACK, BLACK, '-'])
})

test('sprey basılı tutuldukça püskürtür', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(32)
  await page.keyboard.press('Shift+B')
  const point = await pad.at(32, 16, 16)
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.waitForTimeout(500)
  await page.mouse.up()
  const file = await pad.saved()
  const count = Array.from({ length: 1024 }, (_, i) => file.at(i % 32, Math.floor(i / 32))).filter((color) => color === BLACK).length
  expect(count).toBeGreaterThan(15)
  await page.keyboard.press('ControlOrMeta+z')
  expect((await pad.saved('boş.png')).at(16, 16)).toBe('-')
})

test('seçimden fırça yapılır, saklanır ve ayarlardan silinir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[1, 1], [3, 3]])
  await page.keyboard.press('m')
  await pad.drag(16, [[1, 1], [3, 3]])
  await page.keyboard.press('ControlOrMeta+b')
  await pad.drag(16, [[10, 10]])
  await page.getByRole('button', { name: 'Fırçayı Sakla' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Ad').fill('Çapraz')
  await dialog.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByLabel('Saklanan fırçalar')).toBeVisible()
  await pad.screenshot('kendi-fircam')
  const file = await pad.saved()
  expect([file.at(9, 9), file.at(10, 10), file.at(11, 11), file.at(10, 9)]).toEqual([BLACK, BLACK, BLACK, '-'])

  await page.keyboard.press('ControlOrMeta+,')
  await dialog.getByRole('button', { name: 'Fare ve kalem' }).click()
  await pad.screenshot('ayarlar-kalem')
  await dialog.getByRole('button', { name: 'Çapraz fırçasını sil' }).click()
  await expect(dialog.getByText('Henüz yok.')).toBeVisible()
})

test('referans görseli eklenir, ayarlanır ve dışa aktarılmaz', async ({ pad }) => {
  const { page } = pad
  let photo = createSprite({ width: 200, height: 100, colorMode: 'rgb' }, 'K')
  photo = drawOnCel(photo, photo.layers[0].id, photo.frames[0].id, (draft) => {
    for (let y = 0; y < 100; y++) for (let x = 0; x < 200; x++) draft.setPixel(x, y, (0xff000000 | (x << 8) | (y * 2)) >>> 0)
  })
  const path = join(pad.folder, 'manzara.png')
  writeFileSync(path, encodePng(photo, photo.frames[0].id))
  await pad.newSprite(16)
  await pad.answerDialogs({ open: [path] })
  await pad.menu(['Katman', 'Referans Görseli Ekle…'])
  await expect(page.getByText('manzara')).toBeVisible()
  await pad.drag(16, [[2, 2], [12, 2]])
  await pad.screenshot('referans')
  let file = await pad.saved('r.aseprite')
  const colors = renderColors(file.sprite, file.sprite.frames[0].id)
  expect([colors[2 * 16 + 5], colors[6 * 16 + 5]]).toEqual([0xff000000, 0])

  await page.getByText('manzara').click()
  await pad.drag(16, [[2, 5]])
  await expect(page.locator('.toast')).toHaveText(/referans katmanı/)
  await pad.menu(['Katman', 'Referans Ayarları…'])
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Boyut (%)').fill('16')
  await dialog.getByRole('button', { name: 'Uygula' }).click()
  file = await pad.saved('r.aseprite')
  const layer = celLayers(file.sprite.layers).at(-1)!
  expect(getCel(file.sprite, layer.id, file.sprite.frames[0].id)!.size).toEqual({ width: 32, height: 16 })
})

test('dış çizgi, kenar yumuşatma ve geniş pikseller', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await page.keyboard.press('Shift+U')
  await page.getByRole('button', { name: /Dolu Elips/ }).click()
  await page.getByLabel('Kenar yumuşatma').check()
  await pad.drag(16, [[3, 3], [12, 12]])
  let file = await pad.saved()
  const colors = new Set(Array.from({ length: 16 }, (_, x) => file.at(x, 4)))
  expect(colors.size).toBeGreaterThan(2)

  await page.keyboard.press('Shift+O')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Köşeler').getByRole('radio', { name: 'Köşeli' }).click()
  await pad.screenshot('dis-cizgi')
  await dialog.getByRole('button', { name: 'Uygula' }).click()
  file = await pad.saved()
  expect(file.at(2, 7)).toBe(BLACK)

  await pad.menu(['Sprite', 'Piksel Oranı…'])
  await dialog.getByLabel('Piksel (en:boy)').selectOption('Geniş 2:1')
  await dialog.getByRole('button', { name: 'Uygula' }).click()
  await pad.screenshot('genis-piksel')
  expect((await pad.saved('g.aseprite')).sprite.pixelRatio).toEqual({ width: 2, height: 1 })
})

test('RotSprite seçeneği yüzen parçada hemen uygulanır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(32)
  await page.getByRole('button', { name: /Dolu Dikdörtgen/ }).click()
  await pad.drag(32, [[10, 10], [21, 21]])
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('v')
  await page.getByRole('radio', { name: 'RotSprite' }).click()
  const corner = await pad.at(32, 32, -0.5)
  await page.mouse.move(corner.x + 14, corner.y - 14)
  await page.mouse.down()
  await page.mouse.move(corner.x + 14, corner.y + 160, { steps: 6 })
  await page.mouse.up()
  await pad.screenshot('rotsprite')
  await page.keyboard.press('Enter')
  const file = await pad.saved()
  expect(file.at(16, 16)).toBe(BLACK)
})
