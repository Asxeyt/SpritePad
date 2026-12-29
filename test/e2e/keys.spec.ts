import type { SpritePad } from './fixture'
import { expect, test } from './fixture'

const change = async (pad: SpritePad, name: string, key: string): Promise<void> => {
  const dialog = pad.page.getByRole('dialog')
  await dialog.getByRole('button', { name: `${name} tuşunu değiştir` }).click()
  await pad.page.keyboard.press(key)
  await expect(dialog.getByText('Yeni kısayola bas')).toHaveCount(0)
}

test('basılı tutulan tuşlar ve orta tuş değiştirilir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Kısayollar', exact: true }).click()
  await change(pad, 'Kalemde son noktadan düz çizgi; şekillerde kare, daire veya düzgün açı', 'q')
  await change(pad, 'Tuvali kaydır; şekil çizerken şekli taşı', 'Shift')
  await change(pad, 'Süren işi iptal et, seçimi kaldır', 'x')
  // Kareyi kopyalama tuşu harf olamaz.
  await dialog.getByRole('button', { name: 'Sürüklenen kareyi kopyala tuşunu değiştir' }).click()
  await page.keyboard.press('q')
  await expect(dialog.getByText('Bunun için yalnızca Shift')).toBeVisible()
  await page.keyboard.press('Shift')
  await pad.screenshot('tus-ayarlari')
  await expect.poll(() => pad.settings().canvasKeys).toMatchObject({ constrain: 'Q', pan: 'Shift', cancel: 'X', copyCel: 'Shift' })
  await dialog.getByRole('button', { name: 'Fare ve kalem', exact: true }).click()
  await dialog.getByRole('radiogroup', { name: 'Orta tuş' }).getByText('Silsin').click()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // Q basılıyken kalem, son noktadan çizgi çeker; Q'nun kısayolu çalışmaz.
  await pad.drag(16, [[2, 2]])
  await page.keyboard.down('q')
  await pad.drag(16, [[8, 2]])
  await page.keyboard.up('q')
  let image = await pad.saved()
  expect([image.at(5, 2), image.at(5, 3)]).toEqual(['000000ff', '-'])

  // Shift artık tuvali kaydırır, çizmez.
  await page.keyboard.down('Shift')
  await pad.drag(16, [[4, 8], [5, 8]])
  await page.keyboard.up('Shift')
  await page.keyboard.press('ControlOrMeta+0')
  // Orta tuş siler.
  const { x, y } = await pad.at(16, 5, 2)
  await page.mouse.move(x, y)
  await page.mouse.click(x, y, { button: 'middle' })
  image = await pad.saved()
  expect([image.at(4, 2), image.at(5, 2), image.at(4, 8)]).toEqual(['000000ff', '-', '-'])

  // X seçimi kaldırır, renkleri değiştirmez.
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('x')
  await expect(page.getByLabel('Renk kodu')).toHaveValue(/#?000000/)
  await page.keyboard.press('ControlOrMeta+k')
  await dialog.getByRole('button', { name: 'Kısayollar', exact: true }).click()
  await dialog.getByRole('button', { name: 'Bu bölümü varsayılana döndür' }).click()
  await expect.poll(() => pad.settings().canvasKeys).toMatchObject({ constrain: 'Shift', pan: 'Space', cancel: 'Escape' })
})
