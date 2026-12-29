import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixture'

const BLACK = '000000ff'

test('düzenleyici bölünür, iki bölme aynı çizimi ayrı yakınlıkta gösterir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await page.keyboard.press('ControlOrMeta+Alt+ArrowRight')
  const panes = page.locator('.pane')
  await expect(panes).toHaveCount(2)
  await expect(panes.nth(0)).toHaveClass(/active/)

  const zoom = page.locator('.zoom-controls output')
  const before = await zoom.textContent()
  // İkinci bölmeye tıklamak onu etkinleştirir ve oraya çizer.
  const box = (await panes.nth(1).locator('canvas').boundingBox())!
  await page.mouse.click(box.x + box.width / 2 + 2, box.y + box.height / 2 + 2)
  await expect(panes.nth(1)).toHaveClass(/active/)
  await page.mouse.move(0, 0)
  await page.keyboard.press('ControlOrMeta++')
  await expect(zoom).not.toHaveText(before!)
  // Seçim çizgisi ve imleç olmadan iki tuvalde de siyah piksel vardır.
  const count = (index: number) => panes.nth(index).locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true })!
    copy.drawImage(canvas, 0, 0)
    return new Uint32Array(copy.getImageData(0, 0, canvas.width, canvas.height).data.buffer).filter((color) => color === 0xff000000).length
  })
  await expect.poll(() => count(0)).toBeGreaterThan(400)
  await expect.poll(() => count(1)).toBeGreaterThan(400)
  // Fare basılıyken çizilen de diğer bölmede hemen görünür.
  await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2 - 60)
  await page.mouse.down()
  const start = await count(0)
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 - 60, { steps: 5 })
  await expect.poll(() => count(0)).toBeGreaterThan(start)
  await page.mouse.up()
  await pad.screenshot('bolme')

  await page.keyboard.press('ControlOrMeta+Alt+e')
  await expect(panes.nth(0)).toHaveClass(/active/)
  await expect(zoom).toHaveText(before!)

  // Yeni dosya etkin bölmede açılır, diğeri eski çizimde kalır.
  await pad.newSprite(8)
  await expect(panes.nth(0)).toHaveAttribute('aria-label', 'Adsız 2')
  await expect(panes.nth(1)).toHaveAttribute('aria-label', 'Adsız 1')
  await page.keyboard.press('ControlOrMeta+Alt+ArrowDown')
  await expect(panes).toHaveCount(3)
  await page.keyboard.press('ControlOrMeta+Alt+w')
  await page.keyboard.press('ControlOrMeta+Alt+w')
  await expect(page.locator('.canvas')).toHaveCount(1)
  await expect(page.locator('.pane > header')).toHaveCount(0)
  // Son bölme kapanmaz.
  await page.keyboard.press('ControlOrMeta+Alt+w')
  await expect(page.locator('.canvas')).toHaveCount(1)
})

test('Esc ve silme yalnızca etkin bölmede çalışır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.menu(['Görünüm', 'Tuvali Böl', 'Aşağı Böl'])
  await expect(page.locator('.pane')).toHaveCount(2)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('v')
  await page.locator('.canvas').first().focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await page.keyboard.press('F8')
  const steps = page.getByLabel('Geçmiş').getByRole('button')
  // Yeni sprite, seçim, taşıma, seçimi kaldırma: hiçbiri iki kez yapılmadı.
  await expect(steps).toHaveCount(4)
})

test('geçmiş paneli dallar arasında gezdirir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.menu(['Görünüm', 'Paneller', 'Geçmiş'])
  const history = page.getByLabel('Geçmiş')
  await pad.drag(16, [[1, 1]])
  await pad.drag(16, [[3, 3]])
  await page.keyboard.press('ControlOrMeta+z')
  await pad.drag(16, [[5, 5]])
  const steps = history.locator('.history-scroll button')
  await expect(steps).toHaveCount(4)
  await expect(steps.nth(3)).toHaveAttribute('aria-current', 'step')
  await pad.screenshot('gecmis')
  await steps.nth(2).click()
  let saved = await pad.saved('a.aseprite')
  expect([saved.at(1, 1), saved.at(3, 3), saved.at(5, 5)]).toEqual([BLACK, BLACK, '-'])
  await page.keyboard.press('ControlOrMeta+Alt+Shift+z')
  saved = await pad.saved('b.aseprite')
  expect([saved.at(1, 1), saved.at(3, 3), saved.at(5, 5)]).toEqual([BLACK, '-', BLACK])
})

test('çalışma alanı değişir, kaydedilir, yeniden açılınca kalır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  const left = (selector: string) => page.locator(selector).evaluate((element) => element.getBoundingClientRect().left)
  await pad.menu(['Görünüm', 'Çalışma Alanı', 'Solak'])
  await expect.poll(async () => (await left('.toolbar')) > (await left('.stage'))).toBe(true)
  expect(await left('.color-panel')).toBeLessThan(await left('.stage'))
  await pad.screenshot('solak')

  await page.keyboard.press('ControlOrMeta+,')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Çalışma alanı', exact: true }).click()
  await dialog.getByRole('radiogroup', { name: 'Katmanlar' }).getByRole('radio', { name: 'Üstte' }).click()
  await dialog.getByLabel('Araç çubuğundaki sütun sayısı').fill('1')
  await pad.screenshot('calisma-alani')
  await dialog.getByRole('button', { name: 'Şu Anki Hâli Kaydet…' }).click()
  await dialog.getByLabel('Ad', { exact: true }).fill('Tablet')
  await dialog.getByRole('button', { name: 'Kaydet' }).click()
  await expect.poll(async () => (await pad.menu(['Görünüm', 'Çalışma Alanı', 'Tablet'], 'read'))?.checked).toBe(true)
  await pad.menu(['Görünüm', 'Çalışma Alanı', 'Varsayılan'])
  await expect.poll(async () => (await left('.toolbar'))).toBe(0)
  await pad.menu(['Görünüm', 'Çalışma Alanı', 'Tablet'])

  // Panel kenarından sürüklenince genişler.
  const handle = (await page.locator('.dock.left .panel-handle').boundingBox())!
  await page.mouse.move(handle.x + 3, handle.y + 200)
  await page.mouse.down()
  await page.mouse.move(handle.x + 63, handle.y + 200, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await page.locator('.dock.left .dock-line').boundingBox())!.width).toBe(304)
  await pad.screenshot('tablet')

  await page.locator('.canvas').focus()
  await page.keyboard.press('ControlOrMeta+f')
  await expect(page.locator('.toolbar, .dock, .timeline, .status-bar, .tabs')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+f')
  await expect.poll(() => JSON.stringify(pad.settings().workspaces)).toContain('Tablet')
  await expect.poll(() => JSON.stringify(pad.settings().dock)).toContain('304')
  await pad.close()
  await pad.launch()
  await pad.newSprite(8)
  await expect.poll(async () => pad.page.locator('.toolbar').evaluate((element) => element.getBoundingClientRect().right === innerWidth)).toBe(true)
})

test('hızlı başvuru komutları gösterir ve arar', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(8)
  await page.keyboard.press('F1')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Kalem')
  await pad.screenshot('basvuru')
  await dialog.getByRole('searchbox').fill('simetri')
  await expect(dialog.locator('dl > div')).not.toHaveCount(0)
  await dialog.getByRole('searchbox').fill('yokböylebirşey')
  await expect(dialog.locator('dl > div')).toHaveCount(0)
  // Arama kutusunda ilk Esc aramayı temizler.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('yazı boyutu değişince tuval ve imleç kaymaz', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await page.keyboard.press('ControlOrMeta+,')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Görünüm', exact: true }).click()
  await dialog.getByLabel('Yazı ve düğme boyutu (yüzde)').fill('130')
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBeGreaterThan(1.2)
  await page.keyboard.press('ControlOrMeta+0')
  await pad.screenshot('buyuk-yazi')
  await expect(page.locator('.canvas')).toHaveCount(1)
})

test('program dışından gelen dosyalar açılır', async ({ pad }) => {
  await pad.newSprite(16)
  await pad.drag(16, [[2, 2]])
  await pad.saved('a.aseprite')
  copyFileSync(join(pad.folder, 'a.aseprite'), join(pad.folder, 'b.aseprite'))
  await pad.app.evaluate(({ app }, path) => void app.emit('open-file', { preventDefault() {} }, path), join(pad.folder, 'b.aseprite'))
  await expect(pad.page.locator('.tab.active')).toContainText('b.aseprite')
  // Klasör veya bilinmeyen dosya sessizce atlanır.
  await pad.app.evaluate(({ app }, path) => void app.emit('second-instance', {}, ['x', '--flag', 'a.aseprite', 'yok.png', '.'], path), pad.folder)
  await expect(pad.page.locator('.tab.active')).toContainText('a.aseprite')
  await expect(pad.page.locator('.tab')).toHaveCount(2)
  // Pencereye bırakılan dosya: gerçek yolu olan bir File gerektiği için önce bir dosya kutusundan geçer.
  await pad.newSprite(8)
  copyFileSync(join(pad.folder, 'a.aseprite'), join(pad.folder, 'c.aseprite'))
  await pad.page.evaluate(() => {
    const input = Object.assign(document.createElement('input'), { type: 'file', id: 'birak' })
    document.body.append(input)
  })
  await pad.page.locator('#birak').setInputFiles(join(pad.folder, 'c.aseprite'))
  await pad.page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('#birak')!
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(input.files![0])
    input.remove()
    document.querySelector('.canvas')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
  })
  await expect(pad.page.locator('.tab.active')).toContainText('c.aseprite')
})
