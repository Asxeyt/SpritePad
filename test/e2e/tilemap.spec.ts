import { expect, test } from './fixture'

const BLACK = '000000ff'

test('karo haritası: çizdikçe karolar oluşur, karolarla harita döşenir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(32)
  await pad.menu(['Katman', 'Yeni Karo Haritası…'])
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Karo genişliği').fill('8')
  await dialog.getByLabel('Karo yüksekliği').fill('8')
  await dialog.getByRole('button', { name: 'Oluştur' }).click()
  const panel = page.getByRole('complementary', { name: 'Tileset' })
  await expect(panel).toBeVisible()

  await pad.drag(32, [[1, 1], [6, 6]])
  await expect(panel.getByRole('button', { name: 'Karo 1', exact: true })).toBeVisible()
  await pad.drag(32, [[9, 6], [14, 1]])
  await expect(panel.getByRole('button', { name: 'Karo 2', exact: true })).toBeVisible()

  // Karolarla: ilk karoyu alt satıra dizer.
  await panel.getByRole('button', { name: 'Karo 1', exact: true }).click()
  await pad.drag(32, [[2, 26], [30, 26]])
  await panel.getByRole('button', { name: 'Karoyu Yatay Çevir' }).click()
  await pad.drag(32, [[20, 12]])
  await pad.screenshot('karolar')
  let file = await pad.saved('harita.aseprite')
  expect([file.at(1, 25), file.at(9, 25), file.at(25, 25), file.at(30, 30)]).toEqual([BLACK, BLACK, BLACK, BLACK])
  expect([file.at(22, 9), file.at(17, 9)]).toEqual([BLACK, '-'])

  // Karonun kendisi değişince bütün eşleri değişir.
  await page.keyboard.press('Shift+t')
  await panel.getByLabel('Çizince').selectOption({ label: 'Var olanı değiştirsin' })
  await pad.drag(32, [[0, 7]])
  file = await pad.saved('harita.aseprite')
  expect([file.at(0, 7), file.at(0, 31), file.at(24, 31), file.at(23, 15)]).toEqual([BLACK, BLACK, BLACK, BLACK])
  await pad.drag(32, [[28, 2]])
  await expect(page.getByText('boş yerlere çizilmez')).toBeVisible()
})

test('karo haritasında seçim ızgaraya oturur ve karolar taşınır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[1, 1], [6, 6]])
  await pad.menu(['Katman', 'Karolar', 'Karo Haritasına Çevir…'])
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Karo genişliği').fill('8')
  await dialog.getByLabel('Karo yüksekliği').fill('8')
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await page.keyboard.press('Shift+t')
  await page.keyboard.press('m')
  await pad.drag(16, [[2, 2], [5, 5]])
  await pad.screenshot('karo-secimi')
  await page.keyboard.press('v')
  await pad.drag(16, [[3, 3], [10, 12]])
  await page.keyboard.press('Enter')
  const file = await pad.saved('harita.aseprite')
  expect([file.at(1, 1), file.at(9, 9), file.at(14, 14)]).toEqual(['-', BLACK, BLACK])
})

test('karo ayarları sayfası', async ({ pad }) => {
  const { page } = pad
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('dialog').getByRole('button', { name: 'Karolar' }).click()
  await expect(page.getByRole('dialog').getByLabel('Karo genişliği')).toHaveValue('16')
  await pad.screenshot('karo-ayarlari')
})
