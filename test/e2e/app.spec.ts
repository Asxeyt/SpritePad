import { expect, test } from './fixture'

test('menüden yeni sprite oluşturulur', async ({ pad }) => {
  const { page } = pad
  await expect(page.getByText('Yeni bir sprite oluştur veya bir dosya aç.')).toBeVisible()
  await pad.screenshot('01-karsilama')
  expect(await pad.menu(['Dosya', 'Sprite’ı Kapat'], 'read')).toMatchObject({ enabled: false })

  await pad.menu(['Dosya', 'Yeni Sprite…'])
  await expect(page.getByRole('dialog')).toBeVisible()
  // Pencere açıkken menü arkadaki belgeye dokunmamalı.
  await expect.poll(() => pad.menu(['Dosya', 'Yeni Sprite…'], 'read')).toMatchObject({ enabled: false })

  await page.getByLabel('Genişlik').fill('0')
  await expect(page.getByRole('alert')).toContainText('1 ile 4096')
  await expect(page.getByRole('button', { name: 'Oluştur' })).toBeDisabled()
  await pad.screenshot('02-yeni-sprite')

  await page.getByLabel('Genişlik').fill('48')
  await page.getByRole('radio', { name: 'Indexed' }).click()
  await page.keyboard.press('Enter')
  await expect(page.getByText('48 × 32 piksel')).toBeVisible()
  await expect(page.locator('.status-bar')).toContainText('Indexed')
  expect(await pad.menu(['Dosya', 'Sprite’ı Kapat'], 'read')).toMatchObject({ enabled: true })
  expect(await pad.menu(['Düzen', 'Geri Al'], 'read')).toMatchObject({ enabled: false })
})

test('Esc pencereyi sprite açmadan kapatır, sonra yeniden açılabilir', async ({ pad: { page } }) => {
  await page.getByRole('button', { name: /Yeni Sprite/ }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.locator('.canvas')).toHaveCount(0)
  await page.getByRole('button', { name: /Yeni Sprite/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('sekmeler arasında geçilir ve her çizim kendi sekmesinde kalır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[2, 2], [5, 2]])
  await pad.newSprite(64)
  await page.getByRole('button', { name: 'Adsız 1 kaydedilmedi' }).click()
  await expect(page.getByText('16 × 16 piksel')).toBeVisible()
  expect((await pad.saved()).at(5, 2)).toBe('000000ff')
  await page.getByRole('button', { name: 'çizim.png sekmesini kapat' }).click()
  await expect(page.getByText('64 × 64 piksel')).toBeVisible()
})
