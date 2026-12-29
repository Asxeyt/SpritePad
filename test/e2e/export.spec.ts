import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { rgba } from '../../src/core/color'
import { decodeFile } from '../../src/io/formats'
import { encodeJpg } from '../../src/io/jpg'
import { expect, test } from './fixture'

const read = (path: string) => decodeFile(path, new Uint8Array(readFileSync(path)), 'K')

test('slice açılır, özellikleri değişir, dosyalara yazılır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(32)
  await pad.drag(32, [[4, 4], [20, 20]])
  await page.keyboard.press('Shift+c')
  await pad.drag(32, [[2, 2], [25, 17]])
  const list = page.getByLabel('Slice’lar', { exact: true })
  await expect(list).toContainText('Slice 1')
  // Kenarından boyutlanır, içinden taşınır.
  await pad.drag(32, [[20, 28], [29, 30]])
  await expect(list.locator('option')).toHaveCount(3)
  await page.getByRole('button', { name: 'Slice Özellikleri' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Ad', { exact: true }).fill('düğme')
  await dialog.getByLabel('9 parçalı ölçekleme').check()
  await dialog.getByLabel('Dayanak noktası').check()
  await pad.screenshot('slice-ozellik')
  await dialog.getByRole('button', { name: 'Uygula' }).click()
  await expect(list).toContainText('düğme')
  await pad.drag(32, [[10, 10], [10, 12]])
  await pad.screenshot('slice')

  await pad.answerDialogs({ save: join(pad.folder, 'parca.png') })
  await page.getByRole('button', { name: 'Slice’ları Dışa Aktar' }).click()
  await dialog.getByRole('button', { name: 'Dışa Aktar' }).click()
  await expect.poll(() => existsSync(join(pad.folder, 'parca-düğme.png'))).toBe(true)
  expect(read(join(pad.folder, 'parca-Slice 1.png')).width).toBe(24)

  await page.locator('canvas').first().focus()
  await page.keyboard.press('Delete')
  await expect(list.locator('option')).toHaveCount(2)
})

test('sprite sheet ve JSON yazılır, geri açılıp karelere bölünür', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[2, 2], [6, 6]])
  await page.keyboard.press('Alt+n')
  await pad.drag(16, [[10, 2], [10, 9]])
  await page.keyboard.press('ControlOrMeta+e')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Dizilim').selectOption({ label: 'Tek satır' })
  await dialog.getByLabel('Aynı kareleri bir kez koy').uncheck()
  await pad.screenshot('sheet')
  const path = join(pad.folder, 'kahraman.png')
  await pad.answerDialogs({ save: path, open: [path] })
  await dialog.getByRole('button', { name: 'Dışa Aktar' }).click()
  await expect.poll(() => existsSync(join(pad.folder, 'kahraman.json'))).toBe(true)
  const sheet = read(path)
  const data = JSON.parse(readFileSync(join(pad.folder, 'kahraman.json'), 'utf8'))
  const names = Object.keys(data.frames)
  expect([sheet.height, sheet.width]).toEqual([16, 16 * names.length])
  expect(data.meta.image).toBe('kahraman.png')

  await page.keyboard.press('ControlOrMeta+i')
  await expect(dialog.getByLabel('Kare genişliği')).toHaveValue('16')
  await pad.screenshot('sheet-bol')
  await dialog.getByRole('button', { name: 'Uygula' }).click()
  await expect(page.locator('.status-bar, footer').first()).toContainText('16 × 16')
  // Kapanan çizimin tuvali ekranda kalmaz.
  await expect(page.locator('canvas.canvas')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'kahraman', exact: false }).first()).toBeVisible()

  // Vazgeçince açılan sekme kapanır.
  await page.keyboard.press('ControlOrMeta+i')
  await page.keyboard.press('Escape')
  await expect(page.locator('.tab')).toHaveCount(2)
})

test('JPG açılır, JPG ve BMP olarak dışa aktarılır', async ({ pad }) => {
  const { page } = pad
  const path = join(pad.folder, 'foto.jpg')
  const colors = Uint32Array.from({ length: 40 * 30 }, (_, i) => rgba((i % 40) * 6, 100, 50))
  writeFileSync(path, encodeJpg({ width: 40, height: 30, colors }, 90))
  await pad.answerDialogs({ open: [path], save: join(pad.folder, 'cikti.jpg') })
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.getByText('40 × 30')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Alt+Shift+s')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Tür').selectOption({ label: 'JPG görseli' })
  await expect(dialog.getByLabel('JPG kalitesi')).toHaveValue('92')
  await pad.screenshot('disa-aktar')
  await dialog.getByRole('button', { name: 'Dışa Aktar' }).click()
  await expect.poll(() => existsSync(join(pad.folder, 'cikti.jpg'))).toBe(true)
  // Tarayıcının kendi çözücüsü de açabilmeli.
  const bytes = [...readFileSync(join(pad.folder, 'cikti.jpg'))]
  const size = await page.evaluate(async (data) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: 'image/jpeg' }))
    return [image.width, image.height]
  }, bytes)
  expect(size).toEqual([40, 30])
})
