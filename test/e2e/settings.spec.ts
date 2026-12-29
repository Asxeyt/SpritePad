import { expect, test } from './fixture'

const THEMES = ['Koyu', 'Açık', 'Mor', 'Kırmızı', 'Turuncu', 'Pembe', 'Yeşil']

test('yedi tema uygulanır, okunaklıdır ve yeniden açılışta korunur', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  for (const theme of THEMES) {
    await page.keyboard.press('ControlOrMeta+,')
    await page.getByRole('button', { name: 'Görünüm' }).click()
    await page.getByRole('radio', { name: theme }).click()
    if (theme === 'Koyu') await pad.screenshot('03-tema-secimi')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    const contrast = await page.evaluate(() => {
      const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const luminance = (name: string): number => {
        const element = document.createElement('i')
        element.style.color = `var(${name})`
        document.body.append(element)
        probe.fillStyle = getComputedStyle(element).color
        element.remove()
        probe.fillRect(0, 0, 1, 1)
        const [r, g, b] = [...probe.getImageData(0, 0, 1, 1).data].map((value) => {
          const c = value / 255
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const ratio = (a: string, b: string): number => {
        const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
        return (high + 0.05) / (low + 0.05)
      }
      const element = document.body.appendChild(document.createElement('i'))
      element.style.color = 'var(--surface-canvas)'
      probe.fillStyle = getComputedStyle(element).color
      element.remove()
      probe.fillRect(0, 0, 1, 1)
      const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
      return {
        background: `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`,
        worst: Math.min(
          ratio('--text', '--surface'), ratio('--text', '--surface-hover'), ratio('--text-muted', '--surface'),
          ratio('--text-muted', '--surface-canvas'), ratio('--text-muted', '--surface-raised'),
          ratio('--on-accent', '--accent'), ratio('--error', '--surface'), ratio('--accent', '--surface'),
        ),
      }
    })
    expect(contrast.worst, theme).toBeGreaterThanOrEqual(4.5)
    // Pencere açılırken görünen renk (settings/themes.ts) ile CSS'teki aynı olmalı.
    await expect
      .poll(() => pad.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBackgroundColor()), theme)
      .toMatch(new RegExp(contrast.background, 'i'))
    await pad.screenshot(`tema-${theme}`)
  }
  await expect.poll(() => pad.settings().theme).toBe('green')
  await pad.close()
  await pad.launch()
  await expect(pad.page.locator('html')).toHaveAttribute('data-theme', 'green')
})

test('dil değişir, menüye yansır ve yeniden açılışta korunur', async ({ pad }) => {
  await pad.page.keyboard.press('ControlOrMeta+,')
  await pad.page.getByRole('radio', { name: 'English' }).click()
  await expect(pad.page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await pad.page.keyboard.press('Escape')
  await expect.poll(() => pad.menu(['View', 'Language', 'English'], 'read')).toMatchObject({ checked: true })
  await expect.poll(() => pad.settings().language).toBe('en')

  await pad.close()
  await pad.launch()
  await expect(pad.page.getByText('Create a new sprite or open a file.')).toBeVisible()
  await pad.menu(['View', 'Language', 'Türkçe'])
  await expect(pad.page.getByText('Yeni bir sprite oluştur veya bir dosya aç.')).toBeVisible()
})

test('kısayol değiştirilir, çakışma bildirilir ve varsayılana dönülür', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  const tool = page.locator('.tool-options strong')
  const openShortcuts = async () => {
    await page.keyboard.press('ControlOrMeta+,')
    await page.getByRole('button', { name: 'Kısayollar' }).click()
  }

  await openShortcuts()
  await page.getByRole('button', { name: 'Kalem için kısayol ekle' }).click()
  await expect(page.getByText('Tuşa bas…')).toBeVisible()
  // Esc yalnızca kaydı iptal eder.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Kalem için kısayol ekle' }).click()
  await page.keyboard.press('x')
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Ön ve Arka Rengi Değiştir')
  await pad.screenshot('04-kisayollar')
  await page.keyboard.press('Escape')

  await page.keyboard.press('e')
  await expect(tool).toHaveText('Silgi')
  await page.keyboard.press('x')
  await expect(tool).toHaveText('Kalem')
  await expect(page.getByLabel('Renk kodu')).toHaveValue('#000000')

  await openShortcuts()
  await page.getByRole('button', { name: 'Bu bölümü varsayılana döndür' }).click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('x')
  await expect(page.getByLabel('Renk kodu')).toHaveValue('#ffffff')
})

test('tuval ve fare ayarları hemen uygulanır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('button', { name: 'Tuval' }).click()
  await page.getByRole('checkbox', { name: 'Her pikselin çevresine çizgi çiz' }).check()
  await page.getByRole('checkbox', { name: 'Izgarayı göster' }).check()
  await page.getByLabel('Hücre genişliği (piksel)').fill('8')
  await page.getByLabel('Hücre yüksekliği (piksel)').fill('0')
  await pad.screenshot('05-tuval-ayarlari')
  await page.getByRole('button', { name: 'Fare ve kalem' }).click()
  await page.getByRole('radiogroup', { name: 'Sağ tuş' }).getByRole('radio', { name: 'Silsin' }).click()
  await pad.screenshot('06-fare-ayarlari')
  await page.keyboard.press('Escape')
  await expect.poll(() => pad.settings()).toMatchObject({
    showPixelGrid: true, showGrid: true, gridWidth: 8, gridHeight: 16, rightButton: 'eraser',
  })
  await expect.poll(() => pad.menu(['Görünüm', 'Izgara'], 'read')).toMatchObject({ checked: true })

  await pad.drag(16, [[2, 2], [8, 2]])
  await pad.drag(16, [[4, 2]], 'right')
  const { at } = await pad.saved()
  expect([at(3, 2), at(4, 2)]).toEqual(['000000ff', '-'])
})
