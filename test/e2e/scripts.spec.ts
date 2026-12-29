import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { strToU8, zipSync } from 'fflate'
import { decodeFile } from '../../src/io/formats'
import { expect, test } from './fixture'

const read = (path: string) => decodeFile(path, new Uint8Array(readFileSync(path)), 'K')

test('konsolda betik çalışır, kaydedilir ve menüden yeniden çalışır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.menu(['Betikler', 'Betik Konsolu…'])
  const dialog = page.getByRole('dialog')
  const output = dialog.getByRole('log')
  await dialog.getByRole('button', { name: 'Çalıştır' }).click()
  await expect(output).toContainText('16\t16')
  await dialog.getByLabel('Lua kodu').fill('for i = 0, 15 do app.sprite.layer:set(i, i, "#ff0000") end\nprint("bitti")')
  await dialog.getByLabel('Lua kodu').press('ControlOrMeta+Enter')
  await expect(output).toHaveText('bitti')
  await pad.screenshot('konsol')
  await dialog.getByRole('button', { name: 'Kaydet…' }).click()
  await dialog.getByRole('textbox', { name: 'Ad' }).fill('köşegen')
  await dialog.getByRole('button', { name: 'Kaydet', exact: true }).click()
  await expect(output).toContainText('eklendi')
  expect(existsSync(join(pad.folder, 'scripts', 'köşegen.lua'))).toBe(true)
  await dialog.getByRole('button', { name: 'Kapat' }).click()
  expect((await pad.saved('a.aseprite')).at(5, 5)).toBe('ff0000ff')

  await page.locator('canvas').first().focus()
  await page.keyboard.press('ControlOrMeta+z')
  expect((await pad.saved('b.aseprite')).at(5, 5)).toBe('-')
  await pad.menu(['Betikler', 'köşegen'])
  await expect(dialog.getByRole('log')).toHaveText('bitti')
  await dialog.getByRole('button', { name: 'Kapat' }).click()
  expect((await pad.saved('c.aseprite')).at(15, 15)).toBe('ff0000ff')
})

test('hatalı ve bitmeyen betik programı kilitlemez', async ({ pad }) => {
  writeFileSync(join(pad.folder, 'settings.json'), '{"language":"tr","scriptTimeout":1}')
  await pad.close()
  await pad.launch()
  await pad.newSprite(8)
  await pad.page.keyboard.press('ControlOrMeta+Alt+l')
  const dialog = pad.page.getByRole('dialog')
  await dialog.getByLabel('Lua kodu').fill('app.sprite.layer:set(0, 0, "#fff")\nwhile true do end')
  await dialog.getByRole('button', { name: 'Çalıştır' }).click()
  await expect(dialog.getByRole('log')).toContainText('1 saniyede bitmediği için durduruldu')
  await dialog.getByLabel('Lua kodu').fill('\nyok()')
  await dialog.getByRole('button', { name: 'Çalıştır' }).click()
  await expect(dialog.getByRole('log')).toContainText('konsol.lua:2:')
  await dialog.getByRole('button', { name: 'Kapat' }).click()
  expect((await pad.saved('a.aseprite')).at(0, 0)).toBe('-')
})

test('iş akışı kaydedilir, kısayol verilir, toplu dönüştürmede kullanılır', async ({ pad }) => {
  const { page } = pad
  await pad.newSprite(16)
  await pad.drag(16, [[1, 1], [6, 6]])
  await pad.menu(['Betikler', 'İş Akışı Kaydet'])
  await expect.poll(async () => (await pad.menu(['Betikler', 'İş Akışı Kaydet'], 'read'))?.checked).toBe(true)
  await pad.menu(['Sprite', 'Yatay Çevir'])
  await pad.menu(['Sprite', 'Boş Kenarları At'])
  await pad.menu(['Betikler', 'İş Akışı Kaydet'])
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Ad', { exact: true }).fill('çevir')
  await pad.screenshot('is-akisi')
  await dialog.getByRole('button', { name: 'Kaydet' }).click()
  await expect.poll(() => existsSync(join(pad.folder, 'scripts', 'çevir.lua'))).toBe(true)
  expect(readFileSync(join(pad.folder, 'scripts', 'çevir.lua'), 'utf8')).toContain('app.command("sprite.trim")')

  await page.keyboard.press('ControlOrMeta+,')
  await dialog.getByRole('tab', { name: 'Otomasyon' }).or(dialog.getByRole('button', { name: 'Otomasyon' })).first().click()
  await dialog.getByRole('button', { name: /çevir.*kısayol/i }).first().click()
  await page.keyboard.press('ControlOrMeta+Alt+9')
  await expect.poll(() => pad.settings().scriptShortcuts).toEqual({ 'user:çevir.lua': 'CmdOrCtrl+Alt+9' })
  await pad.screenshot('otomasyon')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await pad.saved('ilk.aseprite')
  await pad.newSprite(16)
  await pad.drag(16, [[1, 1], [3, 3]])
  await page.keyboard.press('ControlOrMeta+Alt+9')
  await expect(page.locator('.status-bar, footer').first()).not.toContainText('16 × 16')
  await pad.saved('kaynak.aseprite')

  const again = await pad.newSprite(16).then(() => pad.drag(16, [[2, 2], [9, 4]])).then(() => pad.saved('iki.aseprite'))
  expect(again.sprite.width).toBe(16)
  await pad.answerDialogs({ open: [join(pad.folder, 'iki.aseprite'), join(pad.folder, 'kaynak.aseprite')], save: join(pad.folder, 'iki.gif') })
  await pad.menu(['Dosya', 'Toplu Dönüştür…'])
  await dialog.getByLabel('Yeni biçim').selectOption({ label: 'GIF animasyonu' })
  await dialog.getByRole('radio', { name: 'çevir' }).click()
  await pad.screenshot('toplu')
  await dialog.getByRole('button', { name: 'Dönüştür…' }).click()
  await expect.poll(() => existsSync(join(pad.folder, 'kaynak.gif'))).toBe(true)
  expect(read(join(pad.folder, 'iki.gif')).width).toBeLessThan(16)
})

test('eklenti kurulur, kapatılır ve kaldırılır', async ({ pad }) => {
  const { page } = pad
  // Testler kullanıcının çöp kutusunu doldurmasın.
  await pad.app.evaluate(({ shell }) => {
    const fs = process.getBuiltinModule('node:fs')
    Object.assign(shell, { trashItem: async (path: string) => fs.rmSync(path, { recursive: true }) })
  })
  const zip = join(pad.folder, 'ornek.zip')
  writeFileSync(zip, zipSync({
    'extension.json': strToU8(JSON.stringify({
      name: 'ornek', title: 'Örnek Eklenti', author: 'Ben', description: 'Deneme', scripts: [{ file: 'a.lua', title: 'Boya', shortcut: 'CmdOrCtrl+Alt+8' }], palettes: ['sicak.gpl'],
    })),
    'a.lua': strToU8('require("ortak").boya()'),
    'ortak.lua': strToU8('return { boya = function() app.command("select.all") app.sprite.layer:set(1, 1, "#00ff00") end }'),
    'sicak.gpl': strToU8('GIMP Palette\nName: Sıcak\n#\n255 0 0\n255 128 0\n'),
  }))
  await pad.answerDialogs({ open: [zip] })
  await pad.menu(['Betikler', 'Eklenti Kur…'])
  await expect.poll(async () => (await pad.menu(['Betikler', 'Örnek Eklenti', 'Boya'], 'read'))?.accelerator).toBe('CmdOrCtrl+Alt+8')
  await pad.newSprite(8)
  await page.keyboard.press('ControlOrMeta+Alt+8')
  // Betik çalışırken diğer kısayollar beklemeye alınmaz, çalışmaz.
  await expect(page.locator('.modified')).toHaveCount(1)
  expect((await pad.saved('a.aseprite')).at(1, 1)).toBe('00ff00ff')
  await pad.menu(['Sprite', 'Palet', 'Hazır Paletler…'])
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('sicak')
  await page.keyboard.press('Escape')

  await page.keyboard.press('ControlOrMeta+,')
  await dialog.getByRole('tab', { name: 'Otomasyon' }).or(dialog.getByRole('button', { name: 'Otomasyon' })).first().click()
  await pad.screenshot('eklenti')
  await dialog.getByLabel('Örnek Eklenti', { exact: true }).uncheck()
  await expect.poll(() => pad.menu(['Betikler', 'Örnek Eklenti', 'Boya'], 'read')).toBeNull()
  await dialog.getByRole('button', { name: 'Örnek Eklenti eklentisini çöp kutusuna taşı' }).click()
  await expect(dialog).toContainText('Kurulu eklenti yok')
  expect(existsSync(join(pad.folder, 'extensions', 'ornek'))).toBe(false)
})

test('--batch, pencere açmadan ve açık programa dokunmadan çalışır', async ({ pad }) => {
  await pad.newSprite(8)
  await pad.saved('a.aseprite')
  mkdirSync(join(pad.folder, 'cikti'))
  const electron = await pad.app.evaluate(() => process.execPath)
  const { ELECTRON_RENDERER_URL: _unused, ...env } = process.env
  const run = promisify(execFile)
  const { stderr } = await run(electron, ['.', '--batch', join(pad.folder, 'a.aseprite'), '--save', join(pad.folder, 'cikti/{name}.png'), '--scale', '2'], {
    env: { ...env, SPRITEPAD_USER_DATA: pad.folder },
  })
  expect(stderr).toContain('a.png')
  expect(read(join(pad.folder, 'cikti/a.png')).width).toBe(16)
  await expect(run(electron, ['.', '--batch', '--yok'], { env })).rejects.toMatchObject({ code: 2 })
})
