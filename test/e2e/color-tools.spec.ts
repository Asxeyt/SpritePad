import { expect, test } from './fixture'

const TONES = ['#c0392b', '#27ae60', '#2980b9', '#f1c40f', '#8e44ad', '#888888']

test('gölgelendirici, tonlar ve renk teorisi', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  // Altı renkli şeritler
  await page.getByRole('button', { name: 'Dolu Dikdörtgen' }).click()
  for (const [index, color] of TONES.entries()) {
    await page.getByLabel('Renk kodu').fill(color)
    await pad.drag(16, [[1 + index * 2, 2], [2 + index * 2, 13]])
  }

  // Gölgelendirici: sol tuş koyultur, sağ tuş açar.
  await page.getByRole('button', { name: 'Gölgelendir', exact: true }).click()
  await page.getByRole('spinbutton', { name: 'Boyut' }).fill('3')
  await pad.drag(16, [[1, 11], [12, 11]])
  await pad.screenshot('golge')
  const lum = (hex: string): number => [0, 2, 4].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0)
  let image = await pad.saved()
  for (let x = 1; x <= 12; x++) expect(lum(image.at(x, 11))).toBeLessThan(lum(image.at(x, 5)))
  expect(image.at(14, 11)).toBe('-')
  await page.getByRole('radio', { name: 'Aç', exact: true }).click()
  await pad.drag(16, [[1, 3], [12, 3]])
  image = await pad.saved()
  expect(lum(image.at(5, 3))).toBeGreaterThan(lum(image.at(5, 6)))

  // Tonlar: 10 koyu, 10 açık; sayısı değişir, seçince liste yerinde kalır.
  await page.getByLabel('Renk kodu').fill('#c0392b')
  await page.getByRole('button', { name: 'Koyu ve açık tonlar' }).click()
  const darker = page.getByRole('group', { name: 'Koyular' }).getByRole('button')
  const lighter = page.getByRole('group', { name: 'Açıklar' }).getByRole('button')
  await expect(darker).toHaveCount(10)
  await expect(lighter).toHaveCount(10)
  const third = (await darker.nth(2).getAttribute('aria-label'))!
  await darker.nth(2).click()
  await expect(page.getByLabel('Renk kodu')).toHaveValue(third)
  await expect(darker.nth(2)).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Ton sayısını artır' }).click()
  await expect(darker).toHaveCount(11)
  await page.getByRole('button', { name: 'Ton sayısını azalt' }).click()
  await page.getByRole('button', { name: 'Ana renge dön' }).click()
  await expect(page.getByLabel('Renk kodu')).toHaveValue('#c0392b')
  await pad.screenshot('tonlar')
  const count = await page.locator('.palette button').count()
  await page.getByRole('button', { name: 'Palete ekle', exact: true }).click()
  await expect(page.locator('.palette button')).toHaveCount(count + 21)
  await page.getByRole('button', { name: 'Koyu ve açık tonlar' }).click()

  // Renk teorisi: önizlenir, uygulanır, geri alınır.
  await page.getByRole('button', { name: 'Renk teorisi', exact: true }).click()
  await page.getByRole('combobox', { name: 'Renk düzeni' }).selectOption('triadic')
  await expect(page.getByRole('group', { name: 'Renk teorisi' }).getByRole('button')).toHaveCount(3)
  const before = await pad.saved()
  await page.getByRole('button', { name: 'Bütün sayfaya uygula…' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('combobox', { name: 'Renk düzeni' })).toHaveValue('triadic')
  await dialog.getByRole('combobox', { name: 'Renk düzeni' }).selectOption('monochrome')
  await pad.screenshot('renk-teorisi')
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  const after = await pad.saved()
  expect(after.at(3, 6)).not.toBe(before.at(3, 6))
  expect(after.at(1, 6)).toBe(before.at(1, 6))
  expect(after.at(11, 6)).toBe('888888ff')
  await page.locator('.canvas').focus()
  await page.keyboard.press('ControlOrMeta+z')
  expect((await pad.saved()).at(3, 6)).toBe(before.at(3, 6))
  await page.getByRole('toolbar').getByRole('button', { name: 'Renk Teorisi' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})
