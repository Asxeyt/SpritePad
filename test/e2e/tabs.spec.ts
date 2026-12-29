import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixture'

test('sekmeler sürüklenerek yer değiştirir', async ({ pad }) => {
  const { page } = pad
  for (const size of [8, 16, 24]) await pad.newSprite(size)
  const names = page.locator('.tab-name')
  await expect(names).toHaveText(['Adsız 1', 'Adsız 2', 'Adsız 3'])
  const box = async (index: number) => (await names.nth(index).boundingBox())!
  const first = await box(0)
  const last = await box(2)
  await page.mouse.move(first.x + 10, first.y + 10)
  await page.mouse.down()
  await page.mouse.move(last.x + last.width + 10, first.y + 12, { steps: 6 })
  await expect(page.locator('.tab.drop-after')).toHaveCount(1)
  await pad.screenshot('sekme-surukleme')
  await page.mouse.up()
  await expect(names).toHaveText(['Adsız 2', 'Adsız 3', 'Adsız 1'])
  // Sürüklemek etkin sekmeyi değiştirmez, Esc vazgeçirir.
  await expect(page.locator('.tab.active')).toHaveText('Adsız 3')
  await page.mouse.move(last.x + 10, first.y + 10)
  await page.mouse.down()
  await page.mouse.move(first.x, first.y + 12, { steps: 6 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(names).toHaveText(['Adsız 2', 'Adsız 3', 'Adsız 1'])
  await expect(page.locator('.tab.drop-before, .tab.dragged')).toHaveCount(0)
})

test('sağ tık menüsü yeni sayfa açar ve sayfayı düzenler', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(8)
  await pad.newSprite(16)
  const names = page.locator('.tab-name')
  const menu = page.getByRole('menu')
  const pick = async (index: number, item: string) => {
    await names.nth(index).click({ button: 'right' })
    await menu.getByRole('menuitem', { name: item }).click()
    await expect(menu).toHaveCount(0)
  }
  await names.nth(0).click({ button: 'right' })
  await expect(page.locator('.tab.active')).toHaveText('Adsız 1')
  await expect(menu.getByRole('menuitem', { name: 'Sekmeyi Sola Taşı' })).toBeDisabled()
  await pad.screenshot('sekme-menusu')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  await pick(0, 'Adını Değiştir')
  await page.getByLabel('Ad', { exact: true }).fill('ağaç')
  await page.keyboard.press('Enter')
  await expect(names).toHaveText(['ağaç', 'Adsız 2'])
  await pick(0, 'Sprite’ı Çoğalt')
  await expect(names).toHaveText([/^ağaç$/, 'ağaç kopyası', 'Adsız 2'])
  await expect(page.locator('.tab.active')).toHaveText('ağaç kopyası')
  await pick(1, 'Sekmeyi Sağa Taşı')
  await expect(names).toHaveText([/^ağaç$/, 'Adsız 2', 'ağaç kopyası'])

  await pick(0, 'Yeni Sprite')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
})

test('kaydedilmiş sayfanın adı diskte de değişir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(8)
  await pad.drag(8, [[1, 1]])
  await pad.saved('eski.png')
  const rename = async (name: string) => {
    await page.locator('.tab-name').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Adını Değiştir' }).click()
    await page.getByLabel('Ad', { exact: true }).fill(name)
    await page.keyboard.press('Enter')
  }
  await rename('yeni')
  await expect(page.locator('.tab-name')).toHaveText('yeni.png')
  await expect(page.locator('.modified')).toHaveCount(0)
  expect([existsSync(join(pad.folder, 'eski.png')), existsSync(join(pad.folder, 'yeni.png'))]).toEqual([false, true])
  await pad.answerDialogs({})
  await rename('a/b')
  await expect.poll(() => pad.messages()).toEqual([expect.stringContaining('karakterleri bulunamaz')])
  await expect(page.locator('.tab-name')).toHaveText('yeni.png')
})
