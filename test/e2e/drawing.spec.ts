import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixture'

const BLACK = '000000ff'
const WHITE = 'ffffffff'

test('fareyle çizilir, geri alınır, yinelenir ve kaydedilir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[2, 3], [9, 3], [9, 8]])
  await expect(page.locator('.modified')).toBeVisible()
  await expect(page.locator('.cursor-position')).toHaveText('9, 8')
  const drawn = await pad.saved()
  expect([drawn.at(2, 3), drawn.at(6, 3), drawn.at(9, 8), drawn.at(2, 4)]).toEqual([BLACK, BLACK, BLACK, '-'])

  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('.modified')).toBeVisible()
  expect((await pad.saved()).at(6, 3)).toBe('-')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  expect((await pad.saved()).at(6, 3)).toBe(BLACK)
})

test('araçlar kısayolla seçilir ve doğru şekli çizer', async ({ pad }) => {
  const { page } = pad
  const tool = page.locator('.tool-options strong')
  await pad.newSprite(16)

  await page.keyboard.press('u')
  await expect(tool).toHaveText('Dikdörtgen')
  await pad.drag(16, [[1, 1], [6, 5]])
  await page.keyboard.press('g')
  await page.keyboard.press('x')
  await pad.drag(16, [[3, 3]])
  await page.keyboard.press('u')
  await page.keyboard.press('u')
  await expect(tool).toHaveText('Dolu Dikdörtgen')
  await page.keyboard.press('Shift+U')
  await expect(tool).toHaveText('Elips')
  await page.keyboard.press('Shift+U')
  await expect(tool).toHaveText('Dolu Elips')
  await pad.drag(16, [[9, 9], [13, 13]])
  await page.keyboard.press('e')
  await pad.drag(16, [[1, 1]])

  const { at } = await pad.saved()
  expect([at(2, 1), at(3, 3), at(8, 8), at(11, 11), at(9, 9), at(1, 1)])
    .toEqual([BLACK, WHITE, '-', WHITE, '-', '-'])
})

test('sağ tuş, Alt ile renk seçme, Shift ile düz çizgi ve kare', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[0, 0]], 'right')
  await pad.drag(16, [[0, 15]])
  await page.keyboard.down('Shift')
  await pad.drag(16, [[15, 15]])
  await page.keyboard.up('Shift')

  await page.keyboard.down('Alt')
  await pad.drag(16, [[0, 0]])
  await page.keyboard.up('Alt')
  await expect(page.getByLabel('Renk kodu')).toHaveValue('#ffffff')

  await page.keyboard.press('u')
  await page.keyboard.down('Shift')
  await pad.drag(16, [[4, 4], [8, 6]])
  await page.keyboard.up('Shift')

  const { at } = await pad.saved()
  expect([at(0, 0), at(7, 15), at(15, 15), at(8, 8), at(8, 6), at(6, 6)])
    .toEqual([WHITE, BLACK, BLACK, WHITE, WHITE, '-'])
})

test('kalemle çizerken kıpırdayan fare çizgiye karışmaz', async ({ pad }) => {
  await pad.newSprite(16)
  const points = await Promise.all([[2, 2], [12, 12], [6, 2]].map(([x, y]) => pad.at(16, x, y)))
  await pad.page.locator('.canvas').evaluate((canvas, [start, mouse, end]) => {
    // Gerçek bir kalem olmadığı için yakalama taklit edilir.
    canvas.setPointerCapture = () => {}
    const send = (type: string, pointerType: string, { x, y }: { x: number; y: number }): void => {
      const pointerId = pointerType === 'pen' ? 7 : 1
      canvas.dispatchEvent(
        new PointerEvent(type, { pointerId, pointerType, clientX: x, clientY: y, buttons: 1, bubbles: true }),
      )
    }
    send('pointerdown', 'pen', start)
    send('pointermove', 'mouse', mouse)
    send('pointerup', 'mouse', mouse)
    send('pointermove', 'pen', end)
    send('pointerup', 'pen', end)
  }, points)
  const { at } = await pad.saved()
  expect([at(2, 2), at(4, 2), at(6, 2), at(12, 12), at(7, 7)]).toEqual([BLACK, BLACK, BLACK, '-', '-'])
})

test('Esc süren çizimi iptal eder, çizerken geri alma çalışmaz', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[1, 1]])
  const from = await pad.at(16, 5, 5)
  const to = await pad.at(16, 10, 10)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y)
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  const { at } = await pad.saved()
  expect([at(1, 1), at(5, 5), at(10, 10)]).toEqual([BLACK, '-', '-'])
})

test('tekerlek imlecin altında yakınlaştırır, boşluk tuşu kaydırır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(64)
  const zoom = page.locator('.zoom-controls output')
  const cursor = page.locator('.cursor-position')
  const point = await pad.at(64, 20, 20)
  await page.mouse.move(point.x, point.y)
  await expect(cursor).toHaveText('20, 20')
  const before = await zoom.textContent()
  await page.mouse.wheel(0, -120)
  await expect(zoom).not.toHaveText(before!)
  await page.mouse.move(point.x + 1, point.y)
  await expect(cursor).toHaveText('20, 20')

  await page.keyboard.down('Space')
  await page.mouse.down()
  await page.mouse.move(point.x + 60, point.y + 40, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  await page.mouse.move(point.x + 59, point.y + 40)
  await expect(cursor).toHaveText('20, 20')
  await expect(page.locator('.modified')).toHaveCount(0)

  await page.keyboard.press('3')
  await expect(zoom).toHaveText('%400')
  await page.keyboard.press('ControlOrMeta+0')
  await expect(zoom).toHaveText(before!)
})

test('renk paneli: palet, kod ve kaydırıcı aynı rengi gösterir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  const code = page.getByLabel('Renk kodu')
  await page.getByRole('button', { name: '#c8443c' }).click()
  await expect(code).toHaveValue('#c8443c')
  await page.getByRole('radio', { name: 'RGB' }).click()
  await expect(page.getByRole('spinbutton', { name: 'Kırmızı' })).toHaveValue('200')
  await code.fill('#3366cc80')
  await code.press('Enter')
  await pad.drag(16, [[4, 4]])
  await page.getByRole('radio', { name: 'HSV' }).click()
  await page.getByRole('slider', { name: 'Parlaklık' }).fill('0')
  await page.getByRole('slider', { name: 'Parlaklık' }).fill('100')
  // Siyaha inip çıkınca ton kaybolmamalı.
  await expect(code).toHaveValue('#4080ff80')
  expect((await pad.saved()).at(4, 4)).toBe('3366cc80')
})

test('PNG açılır, bozuk dosya anlaşılır biçimde bildirilir', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16, 'Indexed')
  await page.getByRole('button', { name: '#5fae4e' }).click()
  await pad.drag(16, [[3, 3]])
  await pad.saved('ağaç.png')
  await page.keyboard.press('ControlOrMeta+w')
  const broken = join(pad.folder, 'bozuk.png')
  writeFileSync(broken, 'bu bir resim değil, düz yazı dosyası')

  await pad.answerDialogs({ open: [broken, join(pad.folder, 'ağaç.png')] })
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.getByRole('button', { name: 'ağaç.png', exact: true })).toBeVisible()
  await expect(page.locator('.status-bar')).toContainText('Indexed')
  expect(await pad.messages()).toEqual(['“bozuk.png” açılamadı Bu dosya bir PNG değil.'])
  // Dosyayı Chromium'un kendi okuyucusu da aynı görmeli.
  expect((await pad.saved('kopya.png')).at(3, 3)).toBe('5fae4eff')
})

test('kaydedilmemiş çizim sormadan kapanmaz', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[3, 3]])
  await pad.answerDialogs({ message: 1 })
  await page.keyboard.press('ControlOrMeta+w')
  await expect.poll(() => pad.messages()).toHaveLength(1)
  await pad.app.evaluate(({ app }) => app.quit())
  await expect.poll(() => pad.messages()).toHaveLength(2)
  await expect(page.locator('.canvas')).toBeVisible()

  await pad.answerDialogs({ message: 2 })
  const closed = pad.app.waitForEvent('close')
  await pad.app.evaluate(({ app }) => app.quit())
  await closed
})

test('fırça önizlemesi gri saydamlık deseninde de görünür', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  const { x, y } = await pad.at(16, 8, 8)
  await page.mouse.move(x, y)
  const darkest = () =>
    page.locator('.canvas').evaluate((canvas: HTMLCanvasElement, { x, y }) => {
      const box = canvas.getBoundingClientRect()
      const ratio = canvas.width / box.width
      const radius = Math.round(30 * ratio)
      const { data } = canvas
        .getContext('2d')!
        .getImageData((x - box.x) * ratio - radius, (y - box.y) * ratio - radius, radius * 2, radius * 2)
      const levels = data.filter((_, index) => index % 4 === 0)
      return [Math.min(...levels), Math.max(...levels)]
    }, { x, y })
  await expect.poll(darkest).toEqual([0, 255])
  await expect(page.locator('.color-panel')).toHaveJSProperty('scrollWidth', 243)
})
