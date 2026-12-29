import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixture'
import type { SpritePad } from './fixture'

const BLACK = '000000ff'

/** Dört karede sağa giden nokta çizer. */
async function drawWalk(pad: SpritePad): Promise<void> {
  await pad.newSprite(16)
  for (let frame = 0; frame < 4; frame++) {
    if (frame > 0) await pad.page.keyboard.press('Alt+b')
    await pad.drag(16, [[2 + frame * 3, 8], [2 + frame * 3, 11]])
  }
}

test('kareler çizilir, oynatılır ve gidiş dönüş etiketi uygulanır', async ({ pad }) => {
  const { page } = pad
  await drawWalk(pad)
  const shown = page.locator('.frame-number.active-frame')
  await expect(page.getByRole('columnheader', { name: /^Kare \d/ })).toHaveCount(4)
  await expect(shown).toHaveText('4')
  await page.keyboard.press('ArrowRight')
  await expect(shown).toHaveText('1')

  const seen = await page.evaluate(async () => {
    const frames: string[] = []
    const read = (): void => {
      const text = document.querySelector('.frame-number.active-frame')!.textContent!
      if (frames.at(-1) !== text) frames.push(text)
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    const start = performance.now()
    while (performance.now() - start < 1000) {
      read()
      await new Promise(requestAnimationFrame)
    }
    return frames.slice(0, 6).join('')
  })
  expect(seen).toBe('123412')
  // Tuvale ilk tıklama yalnızca durdurur ve başlanan kareye döner.
  await pad.drag(16, [[0, 0]])
  await expect(page.getByRole('button', { name: 'Oynat / Durdur' })).toHaveAttribute('aria-pressed', 'false')
  await expect(shown).toHaveText('1')
  expect((await pad.saved('a.aseprite')).at(0, 0)).toBe('-')

  await page.keyboard.press('F6')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Ad').fill('yürüme')
  await dialog.getByLabel('Son kare').fill('3')
  await dialog.getByLabel('Oynatma yönü').selectOption('Gidiş dönüş (ping-pong)')
  await pad.screenshot('etiket')
  await dialog.getByRole('button', { name: 'Uygula' }).click()
  await expect(page.locator('.tag')).toHaveText('yürüme')
  const { sprite } = await pad.saved('a.aseprite')
  expect(sprite.tags[0]).toMatchObject({ name: 'yürüme', from: 0, to: 2, direction: 'pingpong' })
})

test('hücreler sürüklenerek taşınır, kareler yer değiştirir, süre yazılır', async ({ pad }) => {
  const { page } = pad
  await drawWalk(pad)
  const cel = (number: number) => page.getByRole('gridcell', { name: `Katman 1, kare ${number}` })
  await cel(1).click()
  await cel(1).dragTo(cel(3))
  await expect(cel(1)).toHaveAttribute('data-kind', 'empty')
  await expect(page.locator('.frame-number.active-frame')).toHaveText('3')

  const frame = (number: number) => page.getByRole('columnheader', { name: `Kare ${number}`, exact: true })
  await frame(4).click()
  await frame(4).dragTo(frame(1), { targetPosition: { x: 3, y: 10 } })
  await expect(cel(2)).toHaveAttribute('data-kind', 'empty')
  await page.getByLabel('Süre (ms)').fill('250')
  await page.keyboard.press('Enter')
  const file = await pad.saved('a.aseprite')
  expect([file.at(11, 8), file.sprite.frames[0].duration]).toEqual([BLACK, 250])

  // Numaraların üzerinden sürüklemek aralık seçer.
  await frame(2).click()
  const from = (await frame(3).boundingBox())!
  const to = (await frame(4).boundingBox())!
  await page.mouse.move(from.x + 8, from.y + 8)
  await page.mouse.down()
  await page.mouse.move(to.x + 8, to.y + 8, { steps: 4 })
  await page.mouse.up()
  await expect(page.locator('.frame-number[data-selected]')).toHaveCount(2)
  await page.keyboard.press('Alt+c')
  await expect(page.locator('.frame-number')).toHaveCount(2)
})

test('onion skin ve önizleme penceresi', async ({ pad }) => {
  const { page } = pad
  await drawWalk(pad)
  await page.keyboard.press('ArrowLeft')
  const pixel = async (x: number, y: number) => {
    const { x: left, y: top } = await pad.at(16, x, y)
    return page.evaluate(([px, py]) => {
      const canvas = document.querySelector<HTMLCanvasElement>('.canvas')!
      const box = canvas.getBoundingClientRect()
      const ratio = devicePixelRatio
      const copy = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
      copy.drawImage(canvas, -Math.floor((px - box.left) * ratio), -Math.floor((py - box.top) * ratio))
      return [...copy.getImageData(0, 0, 1, 1).data]
    }, [left, top])
  }
  await page.keyboard.press('F3')
  await expect.poll(async () => { const [r, , b] = await pixel(5, 9); return r - b }).toBeGreaterThan(40)
  await expect.poll(async () => { const [r, , b] = await pixel(11, 9); return b - r }).toBeGreaterThan(40)
  await pad.screenshot('onion-skin')

  // Önizleme, tuval dururken de oynar.
  const looks = await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.preview-window canvas')!
    const seen = new Set<string>()
    const start = performance.now()
    while (performance.now() - start < 700) {
      seen.add(canvas.toDataURL())
      await new Promise(requestAnimationFrame)
    }
    return seen.size
  })
  expect(looks).toBe(4)
  const window = page.locator('.preview-window')
  const before = (await window.boundingBox())!
  await page.mouse.move(before.x + 20, before.y + 10)
  await page.mouse.down()
  await page.mouse.move(before.x - 80, before.y - 40, { steps: 5 })
  await page.mouse.up()
  const after = (await window.boundingBox())!
  expect([Math.round(before.x - after.x), Math.round(before.y - after.y)]).toEqual([100, 50])
})

test('GIF ve PNG dizisi dışa aktarılır, sıralı PNG’ler animasyon olarak açılır', async ({ pad }) => {
  const { page } = pad
  await drawWalk(pad)
  const dialog = page.getByRole('dialog')
  await pad.answerDialogs({ save: join(pad.folder, 'yuru.gif') })
  await page.keyboard.press('ControlOrMeta+Alt+Shift+s')
  await dialog.getByLabel('Büyütme (kat)').fill('2')
  await pad.screenshot('dışa-aktar')
  await dialog.getByRole('button', { name: 'Dışa aktar…' }).click()
  await expect(page.locator('.toast')).toHaveText('Dışa aktarıldı.')

  // Dosyayı bizim okuyucumuz değil, Chromium'un kendi GIF çözücüsü açar.
  const gif = readFileSync(join(pad.folder, 'yuru.gif')).toString('base64')
  const decoded = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))
    const decoder = new ImageDecoder({ type: 'image/gif', data: bytes })
    await decoder.tracks.ready
    const { frameCount, repetitionCount } = decoder.tracks.selectedTrack!
    const columns: number[] = []
    let duration = 0
    let width = 0
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
      const { image } = await decoder.decode({ frameIndex })
      const canvas = new OffscreenCanvas(image.displayWidth, image.displayHeight)
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const row = context.getImageData(0, 18, canvas.width, 1).data
      columns.push([...Array(canvas.width).keys()].findIndex((x) => row[x * 4 + 3] > 0))
      duration = image.duration!
      width = canvas.width
    }
    return { columns, duration, width, repeats: repetitionCount }
  }, gif)
  expect(decoded).toMatchObject({ columns: [4, 10, 16, 22], duration: 100_000, width: 32, repeats: Infinity })

  await pad.answerDialogs({ save: join(pad.folder, 'kare.png') })
  await page.keyboard.press('ControlOrMeta+Alt+Shift+s')
  await dialog.getByLabel('Tür').selectOption({ label: 'PNG dizisi (her kare bir dosya)' })
  await dialog.getByRole('button', { name: 'Dışa aktar…' }).click()
  const names = ['kare1.png', 'kare2.png', 'kare3.png', 'kare4.png']
  await expect.poll(() => readdirSync(pad.folder).filter((name) => name.startsWith('kare'))).toEqual(names)

  await pad.answerDialogs({ open: names.map((name) => join(pad.folder, name)), message: 0 })
  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.locator('.tab.active')).toContainText('kare')
  await expect(page.locator('.frame-number')).toHaveCount(4)
})
