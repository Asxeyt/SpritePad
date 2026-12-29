import type { SpritePad } from './fixture'
import { expect, test } from './fixture'

const tab = (pad: SpritePad, name: string) => pad.page.getByRole('tab', { name })

/** Paneli adından tutup konteynerin içindeki yere (0-1) sürükler. */
async function dragPanel(pad: SpritePad, name: string, onto: string, x: number, y: number, shot?: string): Promise<void> {
  const { page } = pad
  const from = (await tab(pad, name).boundingBox())!
  const to = (await page.locator(onto).boundingBox())!
  await page.mouse.move(from.x + 12, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width * x, to.y + to.height * y, { steps: 6 })
  await expect(page.locator('.panel-drop')).toHaveCount(1)
  if (shot) await pad.screenshot(shot)
  await page.mouse.up()
  await expect(page.locator('.panel-drag')).toHaveCount(0)
}

test('araçlar, renkler ve katmanlar sağda üç sekme olur, yeniden açılınca kalır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.screenshot('yerlesim-varsayilan')
  await dragPanel(pad, 'Araçlar', '.color-panel', 0.5, 0.5, 'panel-surukleme')
  await expect(page.locator('.dock.left')).toHaveCount(0)
  await dragPanel(pad, 'Katmanlar', '.dock.right .dock-body', 0.5, 0.5)
  await expect(page.locator('.dock.bottom')).toHaveCount(0)
  await expect(page.locator('.dock.right [role="tab"]')).toHaveText(['Renkler', 'Araçlar', 'Katmanlar'])
  await expect(page.locator('.timeline')).toBeVisible()
  await pad.screenshot('sekme-katmanlar')
  await tab(pad, 'Araçlar').click()
  await expect(page.locator('.toolbar')).toBeVisible()
  await expect(page.locator('.timeline')).toHaveCount(0)
  await pad.screenshot('sekme-araclar')
  await page.getByRole('button', { name: 'Dolu Dikdörtgen' }).click()
  await tab(pad, 'Renkler').click()
  await expect(page.getByLabel('Renk kodu')).toBeVisible()

  // Arkadaki sekmenin tuşu onu kapatmaz, öne getirir; önündekinin tuşu kapatır.
  await page.locator('.canvas').focus()
  await page.keyboard.press('Tab')
  await expect(tab(pad, 'Katmanlar')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Tab')
  await expect(tab(pad, 'Katmanlar')).toHaveCount(0)
  await page.keyboard.press('Tab')

  // Çizim, tuvalin yeni boyunda da doğru yere gider.
  await page.keyboard.press('b')
  await page.keyboard.press('ControlOrMeta+0')
  await pad.drag(16, [[3, 3]])
  expect((await pad.saved()).at(3, 3)).toBe('000000ff')
  // Ayarlar kısa bir beklemeden sonra diske yazılır.
  await expect.poll(() => JSON.stringify(pad.settings().dock)).toContain('["color","tools","timeline"]')
  await pad.close()
  await pad.launch()
  await pad.newSprite(8)
  await expect(pad.page.locator('.dock.right [role="tab"]')).toHaveText(['Renkler', 'Araçlar', 'Katmanlar'])
})

test('panel tuvalin kenarına ve başka panelin yanına bırakılır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await dragPanel(pad, 'Renkler', '.canvas-area', 0.5, 0.9, 'panel-alta')
  await expect(page.locator('.dock.bottom .color-panel')).toBeVisible()
  await pad.screenshot('renk-altta')
  await dragPanel(pad, 'Renkler', '.timeline', 0.03, 0.5)
  // Aynı sırada, katmanların solunda.
  await expect(page.locator('.dock.bottom .dock-line')).toHaveCount(1)
  await expect(page.locator('.dock.bottom [role="tab"]')).toHaveText(['Renkler', 'Katmanlar'])
  await pad.screenshot('renk-yaninda')
  const splitter = page.locator('.dock.bottom .splitter')
  const box = (await splitter.boundingBox())!
  await page.mouse.move(box.x, box.y + 40)
  await page.mouse.down()
  await page.mouse.move(box.x - 100, box.y + 40, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => Math.round((await splitter.boundingBox())!.x - box.x)).toBe(-100)

  await dragPanel(pad, 'Araçlar', '.canvas-area', 0.5, 0.05)
  await expect(page.locator('.dock.top .toolbar')).toBeVisible()
  await pad.screenshot('araclar-ustte')
  // Esc vazgeçirir.
  const from = (await tab(pad, 'Araçlar').boundingBox())!
  await page.mouse.move(from.x + 5, from.y + 5)
  await page.mouse.down()
  await page.mouse.move(300, 300, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.locator('.dock.top .toolbar')).toBeVisible()
  await expect(page.locator('.panel-drag')).toHaveCount(0)
})

test('panelin yeri sağ tık menüsünden, menüden ve ayarlardan seçilir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await tab(pad, 'Katmanlar').click({ button: 'right' })
  await pad.screenshot('panel-menusu')
  await page.getByRole('menuitem', { name: '“Renkler” ile sekme yap' }).click()
  await expect(page.locator('.dock.right [role="tab"]')).toHaveText(['Renkler', 'Katmanlar'])
  await page.getByRole('button', { name: 'Katmanlar panelinin yeri' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Üste al' }).click()
  await expect(page.locator('.dock.top .timeline')).toBeVisible()
  await pad.menu(['Görünüm', 'Paneller', 'Panellerin Yeri', 'Araçlar', 'Sağda'])
  await expect(page.locator('.dock.right .toolbar')).toBeVisible()
  await tab(pad, 'Araçlar').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Paneli kapat' }).click()
  await expect(page.locator('.toolbar')).toHaveCount(0)
  await pad.menu(['Görünüm', 'Çalışma Alanı', 'Sağda sekmeler'])
  await expect(page.locator('.dock [role="tab"]')).toHaveText(['Araçlar', 'Renkler', 'Katmanlar'])
  await pad.screenshot('sagda-sekmeler')
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Çalışma alanı', exact: true }).click()
  await dialog.getByLabel('Renkler panelinin boyu (piksel)').fill('360')
  await pad.screenshot('ayar-yerlesim')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await page.locator('.dock.right').boundingBox())!.width).toBe(360)
})

test('kapatılan önizleme bir sonraki açılışta yine açıktır', async ({ pad }) => {
  await pad.newSprite(16)
  await expect(pad.page.locator('.preview-window')).toBeVisible()
  await pad.page.keyboard.press('F7')
  await expect(pad.page.locator('.preview-window')).toHaveCount(0)
  await pad.page.waitForTimeout(400)
  await pad.close()
  await pad.launch()
  await pad.newSprite(16)
  await expect(pad.page.locator('.preview-window')).toBeVisible()
  // Sol üstteki düğme ayarları açar.
  await pad.page.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  await expect(pad.page.getByRole('dialog')).toBeVisible()
})

test('kapatılan panel düğmeden, menüden ve yeri seçilerek geri gelir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  const close = async (name: string): Promise<void> => {
    await page.getByRole('button', { name: `${name} panelinin yeri` }).click()
    await page.getByRole('menuitem', { name: 'Paneli kapat' }).click()
    await expect(tab(pad, name)).toHaveCount(0)
  }
  for (const name of ['Araçlar', 'Katmanlar', 'Renkler']) await close(name)
  await expect(page.locator('.toast')).toContainText('Paneller düğmesi')
  await pad.screenshot('hepsi-kapali')

  // Sol üstteki düğme
  const panels = page.getByRole('button', { name: 'Paneller', exact: true })
  await panels.click()
  await pad.screenshot('paneller-dugmesi')
  await page.getByRole('menuitemcheckbox', { name: 'Araçlar' }).click()
  await expect(page.locator('.dock.left .toolbar')).toBeVisible()
  // Başka bir panelin üç noktası
  await page.getByRole('button', { name: 'Araçlar panelinin yeri' }).click()
  await page.getByRole('menuitem', { name: '“Renkler” panelini aç' }).click()
  await expect(page.locator('.dock.right .color-panel')).toBeVisible()
  // Kapalı panelin yerini seçmek
  await pad.menu(['Görünüm', 'Paneller', 'Panellerin Yeri', 'Katmanlar', 'Üstte'])
  await expect(page.locator('.dock.top .timeline')).toBeVisible()

  // Arkadaki sekme de kapanır, öne gelmez.
  await pad.menu(['Görünüm', 'Çalışma Alanı', 'Sağda sekmeler'])
  await tab(pad, 'Katmanlar').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Paneli kapat' }).click()
  await expect(tab(pad, 'Katmanlar')).toHaveCount(0)
  await panels.click()
  await page.getByRole('menuitem', { name: 'Panelleri ilk yerlerine döndür' }).click()
  await expect(page.locator('.dock.bottom .timeline')).toBeVisible()
  await expect(page.locator('.dock.left .toolbar')).toBeVisible()
})
