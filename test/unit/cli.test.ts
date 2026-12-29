import { createRequire } from 'node:module'
import { strToU8, zipSync } from 'fflate'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseArguments, parseCommand } from '../../src/cli/args'
import { runCli, type Terminal } from '../../src/cli/run'
import { commands } from '../../src/commands'
import { rgba } from '../../src/core/color'
import { colorAt } from '../../src/core/render'
import { translator } from '../../src/i18n'
import { UserError } from '../../src/i18n/user-error'
import { decodeFile, FORMATS } from '../../src/io/formats'
import { spriteFromImages } from '../../src/io/pictures'
import { scriptRunner } from '../../src/script/engine'
import { isSafePath, readExtension, unpackExtension } from '../../src/script/extension'

const t = translator('tr')
const reason = (work: () => unknown): string => {
  try {
    work()
    return 'sorunsuz'
  } catch (error) {
    return error instanceof UserError ? t(error.key, error.params) : `beklenmeyen: ${error}`
  }
}

describe('komut satırı', () => {
  it('işlemleri yazıldıkları sırayla okur', () => {
    const options = parseArguments(['a.png', '--trim', '--script', 'x.lua', '--resize=8x9', '--param', 'a=b=c', '--frames', '2-3', '--', '-tuhaf.png'])
    expect(options.files).toEqual(['a.png', '-tuhaf.png'])
    expect(options.steps).toEqual([
      { type: 'command', id: 'sprite.trim', args: undefined },
      { type: 'script', path: 'x.lua' },
      { type: 'command', id: 'sprite.size', args: { width: 8, height: 9 } },
    ])
    expect([options.params, options.frames]).toEqual([{ a: 'b=c' }, { from: 2, to: 3 }])
    expect(parseCommand('layer.properties name="iki kelime" opacity=50 visible=true')).toEqual(
      { type: 'command', id: 'layer.properties', args: { name: 'iki kelime', opacity: 50, visible: true } })
  })

  it('yanlış yazılanı söyler', () => {
    expect(reason(() => parseArguments(['--resize', '8']))).toBe('--resize için geçersiz değer: 8')
    expect(reason(() => parseArguments(['--save']))).toBe('--save bir değer bekliyor.')
    expect(reason(() => parseArguments(['--constructor']))).toContain('--constructor diye bir seçenek yok')
    expect(reason(() => parseArguments(['--param', 'x']))).toContain('geçersiz değer')
  })

  let disk: Map<string, Uint8Array>
  let output: string[]
  let errors: string[]
  const terminal = (): Terminal => ({
    locale: 'tr_TR.UTF-8', version: '1.2.3',
    read: async (path) => disk.get(path) ?? Promise.reject(new Error(`yok: ${path}`)),
    write: async (path, bytes) => void disk.set(path, bytes),
    resolve: (...parts) => parts.reduce((base, part) => (part === '..' ? base.replace(/\/?[^/]*$/, '') : base ? `${base}/${part}` : part), ''),
    expand: async (paths) => [...paths],
    print: (text) => void output.push(text),
    printError: (text) => void errors.push(text),
    runScript: scriptRunner(commands, createRequire(import.meta.url).resolve('wasmoon/dist/glue.wasm')),
  })
  const run = (...words: string[]) => runCli(words, terminal())
  const image = (color: number, width = 4, height = 2) => ({ width, height, duration: 100, colors: new Uint32Array(width * height).fill(color) })
  const read = (path: string) => decodeFile(path, disk.get(path)!, '')

  beforeEach(() => {
    output = []
    errors = []
    disk = new Map([
      ['a.png', FORMATS.png.encode(spriteFromImages([image(rgba(255, 0, 0))], ''), 1)],
      ['b.aseprite', FORMATS.aseprite.encode(spriteFromImages([image(rgba(0, 255, 0)), image(rgba(0, 0, 255))], 'K'))],
      ['bozuk.png', new Uint8Array([1])],
    ])
  })

  it('dönüştürür; bozuk dosya diğerlerini durdurmaz', async () => {
    expect(await run('a.png', 'bozuk.png', 'b.aseprite', '--save', 'c/{name}.gif', '--scale', '3')).toBe(1)
    expect(read('c/a.gif')).toMatchObject({ width: 12, height: 6 })
    expect(read('c/b.gif').frames).toHaveLength(2)
    expect(errors).toEqual(['c/a.gif', expect.stringContaining('bozuk.png: '), 'c/b.gif'])
  })

  it('betik, komut, atlas ve bilgi', async () => {
    disk.set('x.lua', strToU8('\uFEFFapp.sprite.layer:set(0, 0, app.params.renk) print(app.sprite.name)'))
    expect(await run('a.png', '--color-mode', 'rgb', '--script', 'x.lua', '--param', 'renk=#0000ff', '--command', 'sprite.flipHorizontal', '--save', 's.png')).toBe(0)
    const sprite = read('s.png')
    expect(colorAt(sprite, sprite.frames[0].id, { x: 3, y: 0 })).toBe(rgba(0, 0, 255))
    expect(output).toEqual(['a.png'])

    expect(await run('a.png', 'b.aseprite', '--sheet', 'atlas.png', '--layout', 'horizontal')).toBe(0)
    expect(read('atlas.png').width).toBe(12)
    expect(Object.keys(JSON.parse(new TextDecoder().decode(disk.get('atlas.json')!)).frames)).toHaveLength(3)

    output = []
    expect(await run('b.aseprite', '--info')).toBe(0)
    expect(JSON.parse(output[0])[0]).toMatchObject({ file: 'b.aseprite', width: 4, height: 2, frames: [{}, {}] })
  })

  it('kare seçimi ve numaralı adlar', async () => {
    expect(await run('b.aseprite', '--save', 'k.png')).toBe(0)
    expect([disk.has('k1.png'), disk.has('k2.png'), disk.has('k.png')]).toEqual([true, true, false])
    expect(await run('b.aseprite', '--frames', '2', '--save', 'tek.png')).toBe(0)
    const sprite = read('tek.png')
    expect(colorAt(sprite, sprite.frames[0].id, { x: 0, y: 0 })).toBe(rgba(0, 0, 255))
    expect(await run('b.aseprite', '--frames', '3', '--save', 'tek.png')).toBe(1)
  })

  it('yanlış komutta hiçbir şey yazmaz', async () => {
    const size = disk.size
    expect(await run('a.png', 'b.aseprite', '--save', 'x.png')).toBe(2)
    expect(await run('a.png', '--save', 'x.xyz')).toBe(2)
    expect(await run('a.png')).toBe(2)
    expect(await run('a.png', '--command', 'script.console', '--save', 'x.png')).toBe(1)
    expect(await run('a.png', '--layer', 'yok', '--save', 'x.png')).toBe(1)
    expect(errors.join('\n')).toContain('“yok” adında bir katman yok')
    expect(disk.size).toBe(size)
  })

  it('yardım ve sürüm, seçilen dilde', async () => {
    expect(await run('--help')).toBe(0)
    expect(await run('--help', '--lang', 'en')).toBe(0)
    expect(await run('--version')).toBe(0)
    expect(output[0]).toContain('SpritePad komut satırı')
    expect(output[1]).toContain('SpritePad command line')
    expect(output[2]).toBe('1.2.3')
    // Yardımda yazan her seçenek gerçekten vardır.
    const known = [...new Set(output[0].match(/--[a-z][a-z-]*/g))]
    for (const option of known) expect(reason(() => parseArguments([option, '1'])), option).not.toContain('seçenek yok')
  })
})

describe('eklenti', () => {
  const manifest = {
    name: 'ornek', title: 'Örnek', version: '1.1', scripts: [{ file: 'betik/a.lua', title: 'Ayna', shortcut: 'CmdOrCtrl+Alt+9' }], palettes: ['p.gpl'],
  }
  const files = (json: unknown = manifest) => ({
    'extension.json': strToU8(JSON.stringify(json)), 'betik/a.lua': strToU8('print(1)'), 'p.gpl': strToU8('GIMP Palette\nName: x\n#\n255 0 0\n'),
  })

  it('zip içinden okunur; tek klasör sıkıştırılmışsa da', () => {
    const plain = readExtension(unpackExtension(zipSync(files())))
    const inFolder = readExtension(unpackExtension(zipSync({ ornek: files(), __MACOSX: { '._x': new Uint8Array(1) } })))
    expect(inFolder).toEqual(plain)
    expect(plain).toMatchObject({ id: 'ornek', title: 'Örnek', scripts: [{ file: 'betik/a.lua', title: 'Ayna', shortcut: 'CmdOrCtrl+Alt+9' }], modules: { 'betik/a': 'print(1)' } })
    expect(plain.palettes).toEqual([{ name: 'p', colors: expect.arrayContaining([rgba(255, 0, 0)]) }])
  })

  it('bozuk veya klasör dışına çıkan eklenti kurulmaz', () => {
    expect(reason(() => unpackExtension(new Uint8Array([1, 2])))).toContain('zip')
    expect(reason(() => unpackExtension(zipSync({ 'a.lua': new Uint8Array() })))).toContain('extension.json')
    // Gizli ve klasör dışına çıkan dosyalar hiç alınmaz.
    expect(Object.keys(unpackExtension(zipSync({ ...files(), 'a/../../kötü.lua': new Uint8Array(), '.gizli': new Uint8Array() })))).toHaveLength(3)
    expect(reason(() => unpackExtension(zipSync({ ...files(), 'C:\\x.lua': new Uint8Array() })))).toContain('C:')
    expect(reason(() => readExtension(files({ ...manifest, name: '../x' })))).toContain('name')
    expect(reason(() => readExtension(files({ ...manifest, scripts: [{ file: 'yok.lua' }] })))).toContain('yok.lua')
    expect(reason(() => readExtension(files(null)))).toContain('okunamadı')
    expect(['a.lua', 'a/b.lua', '', '/a', 'a//b', '..', '.x', 'a\\b'].map(isSafePath)).toEqual([true, true, false, false, false, false, false, false])
  })
})
