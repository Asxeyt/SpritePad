import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixture'

const BLACK = '000000ff'
const WHITE = 'ffffffff'

test('katmanlı çizim .aseprite olarak kaydedilip geri açılır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[2, 2], [8, 2]])
  await page.keyboard.press('Shift+N')
  const layers = page.getByRole('rowheader')
  await expect(layers).toHaveCount(2)
  await expect(page.getByRole('row').nth(1)).toContainText('Katman 2')
  await page.keyboard.press('x')
  await pad.drag(16, [[5, 0], [5, 6]])
  await pad.screenshot('katmanlar')

  let file = await pad.saved('kedi.aseprite')
  expect(file.sprite.layers.map(({ name }) => name)).toEqual(['Katman 1', 'Katman 2'])
  expect([file.at(2, 2), file.at(5, 2), file.at(5, 6)]).toEqual([BLACK, WHITE, WHITE])

  // Üst katmanı en alta sürükle; siyah çizgi öne gelsin.
  await layers.filter({ hasText: 'Katman 2' }).dragTo(layers.filter({ hasText: 'Katman 1' }), { targetPosition: { x: 100, y: 20 } })
  await expect(page.getByRole('row').nth(1)).toContainText('Katman 1')
  file = await pad.saved('kedi.aseprite')
  expect(file.at(5, 2)).toBe(BLACK)

  await page.keyboard.press('ControlOrMeta+w')
  await pad.answerDialogs({ open: [join(pad.folder, 'kedi.aseprite')] })
  await page.keyboard.press('ControlOrMeta+o')
  await expect(layers).toHaveCount(2)
  await expect(page.locator('.tab')).toContainText('kedi.aseprite')
})

test('katman düğmeleri: gizle, kilitle, adlandır, özellikler, sil', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  const toast = page.locator('.toast')
  await page.getByRole('button', { name: 'Katman 1 katmanını kilitle' }).click()
  await pad.drag(16, [[2, 2]])
  await expect(toast).toHaveText(/kilitli/)
  await page.getByRole('button', { name: 'Katman 1 katmanını kilitle' }).click()
  await page.getByRole('button', { name: 'Katman 1 katmanını göster' }).click()
  await pad.drag(16, [[2, 2]])
  await expect(toast).toHaveText(/gizli/)
  await page.getByRole('button', { name: 'Katman 1 katmanını göster' }).click()

  await page.getByText('Katman 1', { exact: true }).dblclick()
  await page.getByRole('textbox', { name: 'Ad' }).fill('Gövde')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('rowheader')).toHaveText('Gövde')

  await pad.drag(16, [[2, 2]])
  await page.keyboard.press('F2')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Opaklık (%)').fill('50')
  await dialog.getByLabel('Karışım modu').selectOption('Çarpma')
  await pad.screenshot('katman-özellikleri')
  await dialog.getByRole('button', { name: 'Uygula' }).click()
  await expect(page.getByRole('rowheader')).toContainText('Çarpma%50')
  expect((await pad.saved('a.aseprite')).at(2, 2)).toBe('00000080')

  await page.getByRole('button', { name: 'Yeni Grup' }).click()
  await expect(page.getByRole('rowheader')).toHaveCount(2)
  await page.getByRole('button', { name: 'Katmanı Sil' }).click()
  await expect(page.getByRole('rowheader')).toHaveCount(1)
  await page.getByRole('button', { name: 'Katmanı Sil' }).click()
  await expect(toast).toHaveText(/en az bir katmanı/)
})

test('seçim: çizimi sınırlar, taşınır, kopyalanır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await page.keyboard.press('m')
  await pad.drag(16, [[2, 2], [5, 5]])
  await page.keyboard.press('b')
  await pad.drag(16, [[0, 3], [15, 3]])
  let drawn = await pad.saved()
  expect([drawn.at(1, 3), drawn.at(2, 3), drawn.at(5, 3), drawn.at(6, 3)]).toEqual(['-', BLACK, BLACK, '-'])

  // Seçimin içinden sürükleyince taşınır.
  await page.keyboard.press('m')
  await pad.drag(16, [[3, 3], [8, 7]])
  await expect(page.locator('.tab .modified')).toBeVisible()
  await page.keyboard.press('v')
  await pad.screenshot('taşıma-kutusu')
  await page.keyboard.press('ArrowRight')
  drawn = await pad.saved()
  expect([drawn.at(2, 3), drawn.at(8, 7), drawn.at(11, 7), drawn.at(12, 7)]).toEqual(['-', BLACK, BLACK, '-'])

  // Alt ile sürüklemek kopyasını taşır.
  await page.keyboard.down('Alt')
  await pad.drag(16, [[9, 7], [3, 13]])
  await page.keyboard.up('Alt')
  await page.keyboard.press('Enter')
  drawn = await pad.saved()
  expect([drawn.at(8, 7), drawn.at(2, 13), drawn.at(5, 13)]).toEqual([BLACK, BLACK, BLACK])

  await page.keyboard.press('ControlOrMeta+x')
  expect((await pad.saved()).at(2, 13)).toBe('-')
  await page.keyboard.press('ControlOrMeta+v')
  await pad.drag(16, [[3, 13], [3, 1]])
  await page.keyboard.press('ControlOrMeta+d')
  drawn = await pad.saved()
  expect([drawn.at(2, 1), drawn.at(5, 1), drawn.at(2, 13)]).toEqual([BLACK, BLACK, '-'])
})

test('kutunun köşesinden boyutlandırır, Esc vazgeçer', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await page.keyboard.press('m')
  await pad.drag(16, [[2, 2], [5, 5]])
  await page.keyboard.press('f')
  await page.keyboard.press('v')
  const corner = await pad.at(16, 5.5, 5.5)
  const target = await pad.at(16, 9.5, 9.5)
  const resize = async (): Promise<void> => {
    await page.mouse.move(corner.x + 5, corner.y + 5)
    await page.mouse.down()
    await page.mouse.move(target.x + 5, target.y + 5, { steps: 5 })
    await page.mouse.up()
  }
  await resize()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Uygula' })).toHaveCount(0)
  await resize()
  await page.getByRole('button', { name: 'Uygula' }).click()
  const drawn = await pad.saved()
  expect([drawn.at(2, 2), drawn.at(9, 9), drawn.at(10, 10), drawn.at(9, 2)]).toEqual([BLACK, BLACK, '-', BLACK])
})

test('köşeli kement ve sihirli değnek', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await page.keyboard.press('Shift+Q')
  for (const point of [[2, 2], [10, 2], [10, 10], [2, 10]] as const) await pad.drag(16, [[...point]])
  await page.keyboard.press('Enter')
  await page.keyboard.press('f')
  await page.keyboard.press('ControlOrMeta+d')
  await page.keyboard.press('w')
  await pad.drag(16, [[5, 5]])
  await page.keyboard.press('ControlOrMeta+Shift+i')
  await page.keyboard.press('x')
  await page.keyboard.press('f')
  const { at } = await pad.saved()
  expect([at(3, 3), at(9, 9), at(0, 0), at(12, 12)]).toEqual([BLACK, BLACK, WHITE, WHITE])
})

test('sprite işlemleri menüden çalışır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[2, 3]])
  await pad.menu(['Sprite', 'Yatay Çevir'])
  expect((await pad.saved()).at(13, 3)).toBe(BLACK)
  await pad.menu(['Sprite', 'Sprite Boyutu…'])
  await page.getByRole('dialog').getByLabel('Genişlik').fill('32')
  await pad.screenshot('sprite-boyutu')
  await page.getByRole('dialog').getByRole('button', { name: 'Uygula' }).click()
  await expect(page.getByText('32 × 16 piksel')).toBeVisible()
  const { at } = await pad.saved()
  expect([at(26, 3), at(27, 3), at(28, 3)]).toEqual([BLACK, BLACK, '-'])
})

test('çöken programda kaydedilmemiş çizim geri gelir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[4, 4]])
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByLabel(/yedek aralığı/).fill('10')
  await page.keyboard.press('Escape')
  await expect.poll(() => { try { return readdirSync(join(pad.folder, 'recovery')).length } catch { return 0 } }, { timeout: 15_000 }).toBe(2)

  // Kapanma işlemleri çalışmadan sonlansın diye doğrudan öldürülür.
  const closed = pad.app.waitForEvent('close')
  execFileSync('kill', ['-9', String(pad.app.process().pid)])
  await closed

  // Pencere sorusu başlangıçta gelir; önce yanıt verilir, sonra arayüz baştan yüklenir.
  await pad.launch({ answerAtStart: 0 })
  await expect(pad.page.locator('.tab')).toContainText('Adsız 1')
  await expect(pad.page.locator('.modified')).toBeVisible()
  expect(await pad.messages()).toContainEqual(expect.stringContaining('1 çizim'))
  expect((await pad.saved()).at(4, 4)).toBe(BLACK)
  await expect.poll(() => readdirSync(join(pad.folder, 'recovery')).length).toBe(0)
})
