import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeEach, describe, expect, it } from 'vitest'
import { commands } from '../../src/commands'
import type { Form } from '../../src/commands/forms'
import { quietUi } from '../../src/commands/quiet'
import type { CommandContext, ScriptAccess } from '../../src/commands/registry'
import { scriptFromSteps } from '../../src/commands/workflow'
import { rgba } from '../../src/core/color'
import { colorAt } from '../../src/core/render'
import type { FileInfo } from '../../src/core/workspace'
import { decodeFile, FORMATS } from '../../src/io/formats'
import { spriteFromImages } from '../../src/io/pictures'
import { scriptRunner } from '../../src/script/engine'
import { fakeUi, picture, testContext } from './helpers'

const runScript = scriptRunner(commands, createRequire(import.meta.url).resolve('wasmoon/dist/glue.wasm'))
const RED = rgba(255, 0, 0)

let app: ReturnType<typeof testContext>
let output: string[]
const doc = () => app.workspace.active!
const run = (code: string, options: { params?: Record<string, string>; modules?: Record<string, string>; seconds?: number; context?: CommandContext } = {}) =>
  runScript({ name: 'deneme.lua', code, print: (line) => output.push(line), ...options }, options.context ?? app.context, options.seconds ?? 5)
const problem = (code: string, options = {}) => run(code, options).then(() => 'sorunsuz', (error) => app.context.t(error.key, error.params))

beforeEach(async () => {
  app = testContext({ ui: fakeUi() })
  output = []
  await app.runner.run('file.new', { width: 8, height: 6, colorMode: 'rgb' })
})

describe('betik', () => {
  it('piksel çizer; bütün betik tek geri alma adımıdır', async () => {
    await run(`
      local s = app.sprite
      local layer = s.layer
      for x = 0, s.width - 1 do layer:set(x, 2, "#ff0000") end
      print(layer:get(3, 2) == color(255, 0, 0), layer:get(3, 1), layer:get(-1, 0), rgba(layer:get(0, 2)))
      layer:set(0, 0, color(0, 0, 255, 128))
      layer:set(99, 99, "#fff")
      s:newLayer("Üst"):set(1, 1, 0xff00ff00)
      print(s.layer.name, #s.layers, s:color(1, 1) == 0xff00ff00)
    `)
    expect(output).toEqual(['true\t0\t0\t255\t0\t0\t255', 'Üst\t2\ttrue'])
    expect(picture(doc().sprite)).toEqual(['#.......', '.#......', '########', '........', '........', '........'])
    expect(doc().history.current.label).toBe('deneme.lua')
    doc().undo()
    expect(doc().sprite.layers).toHaveLength(1)
    expect(doc().canUndo).toBe(false)
  })

  it('hata olunca çizim eski hâline döner, satır söylenir', async () => {
    const before = doc().sprite
    const text = await problem('app.sprite.layer:set(0, 0, "#fff")\napp.sprite.layer.name = "x"\nlocal n = nil\nn.a = 1')
    expect(text).toContain('deneme.lua:4: attempt to index a nil value')
    expect(doc().sprite).toBe(before)
    expect([doc().history.canUndo, doc().history.canRedo, doc().history.size]).toEqual([false, false, 1])
  })

  it('yanlış kullanım anlaşılır biçimde, kullanıcının satırıyla bildirilir', async () => {
    expect(await problem('\napp.sprite.genislik = 3')).toMatch(/deneme\.lua:2: sprite içinde “genislik” yok\. Olanlar: name, path, width/)
    expect(await problem('app.sprite.width = 3')).toContain('deneme.lua:1: “width” değiştirilemez.')
    expect(await problem('app.sprite.layer.opacity = 300')).toContain('“opacity” için geçersiz değer: 300')
    expect(await problem('app.sprite.layer:set(1, 1, {})')).toContain('deneme.lua:1: Renk bekleniyordu')
    expect(await problem('app.command("yok")')).toContain('“yok” adında bir komut yok')
    expect(await problem('app.command("script.reload")')).toContain('komut yok')
    expect(await problem('app.command("sprite.size", { width = 0 })')).toContain('“width” için geçersiz değer: 0')
    expect(await problem('app.sprite.frames[1]:remove()')).toContain('silinemez')
    expect(await problem('app.sprite.layer.isLocked = true app.sprite.layer:set(0, 0, 1)')).toContain('kilitli')
    expect(await problem('x = = 1')).toContain("deneme.lua:1: unexpected symbol near '='")
    expect(await problem('coroutine.wrap(function() app.command("select.all") end)()')).toContain('coroutine içinden')
  })

  it('bilgisayara ve JavaScript’e ulaşamaz', async () => {
    await run(`
      for _, name in ipairs { "os", "io", "debug", "package", "dofile", "loadfile", "__host", "__run", "__code" } do
        if _G[name] ~= nil then print(name) end
      end
      print(getmetatable(app), pcall(setmetatable, app, {}))
      print(pcall(function() return print.constructor end))
      print(load("\\27Lua"))
      print(pcall(require, "fs"))
    `)
    expect(output[0]).toMatch(/^app\tfalse\tcannot change a protected metatable/)
    expect(output[1]).toMatch(/^false/)
    expect(output[2]).toMatch(/^nil\tattempt to load a binary chunk/)
    expect(output[3]).toMatch(/^false\t.*“fs” modülü bulunamadı/)
  })

  it('sonsuz döngü, hatayı yakalasa bile durur', async () => {
    const start = Date.now()
    for (const code of [
      'while true do end',
      'while true do pcall(function() while true do end end) end',
      'local go = coroutine.wrap(function() while true do pcall(function() while true do end end) end end) go()',
    ]) expect(await problem(`app.sprite.layer:set(0, 0, 0xffffffff) ${code}`, { seconds: 0.3 })).toContain('saniyede bitmediği için durduruldu')
    expect(Date.now() - start).toBeLessThan(3000)
    expect(picture(doc().sprite).join('')).not.toContain('#')
  })

  it('pencerede geçen süre sayılmaz; yanıt tablo olarak gelir', async () => {
    let form: Form | null = null
    const askForm = async (given: Form) => {
      form = given
      await new Promise((resolve) => setTimeout(resolve, 400))
      return { renk: RED, adet: 4, ad: 'x', yön: 'sağ', açık: true }
    }
    app = testContext({ ui: fakeUi({ askForm, confirm: async () => false }) })
    await run(`
      local v = app.ask { title = "Gölge", button = "Çiz",
        { id = "renk", type = "color", value = "#ff0000", label = "Renk" },
        { id = "adet", value = 3, min = 1, max = 9, hint = "kaç tane" },
        { id = "ad" }, { id = "yön", type = "choice", options = { "sol", "sağ" } }, { id = "açık", value = false } }
      print(v.adet, v["yön"], v["açık"], v.renk == color(255, 0, 0), app.confirm("?"))
    `, { seconds: 0.3 })
    expect(output).toEqual(['4\tsağ\ttrue\ttrue\tfalse'])
    expect(form!.title).toEqual({ text: 'Gölge' })
    expect(form!.fields.adet).toMatchObject({ type: 'number', min: 1, max: 9, value: 3, hint: { text: 'kaç tane' }, label: { text: 'adet' } })
    expect(form!.fields.renk).toMatchObject({ type: 'color', value: RED })
  })

  it('animasyon, etiket, slice, palet ve seçim', async () => {
    await run(`
      local s = app.sprite
      s.layer.name = "Gövde"
      s.layer:set(0, 0, "#f00", 1)
      s:newFrame(250)
      s.layer:set(1, 0, "#0f0")
      s.frames[1].duration = 40
      s:newTag { name = "koş", from = 1, to = 2, direction = "pingpong" }
      s:newSlice { name = "kutu", x = 1, y = 2, width = 3, height = 4 }.x = 2
      s.palette = { "#ff0000", "#00ff00" }
      s:select(2, 2, 3, 3)
      print(s:isSelected(2, 2), s:isSelected(5, 2), s.frame.number, #s.palette, s.tags[1], s:findLayer("Gövde") == s.layer, s:findLayer("yok"))
      app.command("edit.fill")
      s:deselect()
      s.frame = 1
      print(s.frame.number, s.slices[1].x)
      s.layer:map(function(c, x, y) if c ~= 0 then return color(0, 0, 255) end end)
    `)
    expect(output).toEqual(['true\tfalse\t2\t2\ttag koş\ttrue\tnil', '1\t2'])
    const { sprite } = doc()
    expect(sprite.frames.map(({ duration }) => duration)).toEqual([40, 250])
    expect(sprite.tags[0]).toMatchObject({ name: 'koş', from: 0, to: 1, direction: 'pingpong' })
    expect(colorAt(sprite, sprite.frames[0].id, { x: 0, y: 0 })).toBe(rgba(0, 0, 255))
    expect(colorAt(sprite, sprite.frames[1].id, { x: 3, y: 3 })).not.toBe(0)
    expect(sprite.palette).toHaveLength(3)
  })

  it('komutlar eksik değerleri varsayılanla tamamlar', async () => {
    await run('app.sprite.layer:set(3, 3, "#fff") app.command("edit.outline", { color = "#ff0000" }) print(app.command("palette.remove"), #app.commands() > 150)')
    expect(output).toEqual(['false\ttrue'])
    expect(colorAt(doc().sprite, doc().frameId, { x: 2, y: 3 })).toBe(RED)
  })

  it('paletli çizimde en yakın renk kullanılır, bağlı kareler birlikte değişir', async () => {
    await app.runner.run('file.new', { width: 4, height: 4, colorMode: 'indexed' })
    await run('local s = app.sprite s.palette = { "#000000", "#ff0000" } s.layer:set(0, 0, "#ee1111") print(s.layer:get(0, 0) == color(255, 0, 0))')
    await app.runner.run('frame.duplicateLinked')
    await run('local l = app.sprite.layer l:set(1, 1, "#ff0000", 1) print(l:get(1, 1, 2) ~= 0) l:set(2, 2, "#ff0000", 2)')
    expect(output).toEqual(['true', 'true'])
    expect(picture(doc().sprite)).toEqual(['#...', '.#..', '..#.', '....'])
  })

  it('kılavuzdaki örnekler çalışır, adı geçen her şey vardır', async () => {
    app = testContext({ ui: quietUi() })
    await app.runner.run('file.new', { width: 8, height: 6, colorMode: 'rgb' })
    const guide = readFileSync('docs/otomasyon.md', 'utf8')
    await run('app.sprite.layer:set(2, 2, "#ffffff")')
    for (const [, code] of guide.matchAll(/```lua\n(.*?)```/gs)) await run(code)
    expect(picture(doc().sprite)).toEqual(['........', '........', '..#.....', '...#....', '........', '........'])
    expect(doc().sprite.layers.map(({ name }) => name)).toEqual(['Gölge', expect.any(String)])
    await run(`
      local s = app.sprite
      s:newTag { name = "t", from = 1, to = 1 } s:newSlice { name = "s", x = 0, y = 0, width = 2, height = 2 }
      local function check(object, names) for name in names:gmatch("%a+") do local _ = object[name] end end
      check(s, "width height mode name path isModified layer frame palette layers frames tags slices findLayer newLayer newFrame newTag newSlice color select deselect isSelected save saveSheet activate close")
      check(s.layer, "name isVisible isLocked opacity blend kind layers parent get set map clear remove")
      check(s.frame, "number duration remove") check(s.tags[1], "name from to direction remove") check(s.slices[1], "name x y width height remove")
      check(app, "sprite sprites color background new open command commands ask alert confirm params")
    `)
  })

  it('yanındaki dosyaları ve verilen değerleri kullanır', async () => {
    await run('local m = require "yardim" print(m.iki(4), app.params.renk, require("yardim") == m)', {
      params: { renk: 'mavi' }, modules: { yardim: 'return { iki = function(x) return x * 2 end }' },
    })
    expect(output).toEqual(['8\tmavi\ttrue'])
  })

  it('büyük çizimde de hızlı', async () => {
    await app.runner.run('file.new', { width: 256, height: 256, colorMode: 'rgb' })
    const start = performance.now()
    await run('app.sprite.layer:map(function(_, x, y) return color(x, y, 0) end)')
    expect(performance.now() - start).toBeLessThan(2500)
    expect(colorAt(doc().sprite, doc().frameId, { x: 200, y: 100 })).toBe(rgba(200, 100, 0))
  })
})

describe('dosyalar', () => {
  let written: Map<string, Uint8Array>
  const files = () => ({
    open: async () => [
      { file: { path: '/a.png', name: 'a.png' }, bytes: FORMATS.png.encode(spriteFromImages([{ width: 3, height: 2, duration: 0, colors: new Uint32Array(6).fill(RED) }], ''), 2) },
      { file: { path: '/b.png', name: 'b.png' }, bytes: new Uint8Array([1, 2, 3]) },
    ],
    existing: async () => [],
    chooseSavePath: async (name: string): Promise<FileInfo> => ({ path: name, name: name.split('/').at(-1)! }),
    write: async (file: FileInfo, bytes: Uint8Array) => void written.set(file.path, bytes),
    writeBeside: async (_file: FileInfo, name: string, bytes: Uint8Array) => void written.set(name, bytes),
  })
  beforeEach(() => {
    written = new Map()
  })

  it('betik kaydeder ve dışa aktarır', async () => {
    app = testContext({ files: files(), ui: quietUi() })
    await run(`
      local s = app.new(4, 4)
      s.layer:set(0, 0, "#ff0000")
      s:newFrame()
      s:save("cikti/a.png", { scale = 3 })
      s:save("a.gif")
      s:save("dizi.bmp", { allFrames = true })
      s:saveSheet("atlas.png", { layout = "horizontal", merge = false })
      s:save("a.aseprite")
      print(s.isModified, s.name)
    `)
    expect([...written.keys()]).toEqual(['cikti/a.png', 'a.gif', 'dizi1.bmp', 'dizi2.bmp', 'atlas.png', 'atlas.json', 'a.aseprite'])
    expect(decodeFile('a.png', written.get('cikti/a.png')!, '').width).toBe(12)
    expect(decodeFile('atlas.png', written.get('atlas.png')!, '').width).toBe(8)
    expect(output).toEqual(['false\ta.aseprite'])
    expect(await problem('app.sprite:save("a.xyz")')).toContain('hangi biçimde')
  })

  it('kaydedilen iş akışı betik olur ve toplu dönüştürmede çalışır', async () => {
    const saved: string[] = []
    let steps: { id: never; args: unknown }[] | null = null
    const scripts: ScriptAccess = {
      list: () => [{ id: 'user:akış.lua', title: 'akış' }],
      run: (_id, context) => run(saved[1], { context }),
      runFile: async () => {}, save: async (name, code) => void saved.push(name, code), reload: async () => {}, openFolder() {}, installExtension: async () => {},
      recording: () => steps, setRecording: (isOn) => (steps = isOn ? [] : null),
    }
    const ui = fakeUi({ askForm: async () => ({ name: 'akış' }) })
    app = testContext({ files: files(), ui, scripts })
    app.runner.onRun = (id, args) => { if (!id.startsWith('script.')) steps?.push({ id: id as never, args }) }
    await app.runner.run('file.new', { width: 3, height: 2, colorMode: 'rgb' })
    await app.runner.run('script.record')
    await app.runner.run('sprite.size', { width: 6, height: 4, method: 'nearest' })
    await app.runner.run('layer.toggleLock', { layerId: 1 })
    await app.runner.run('sprite.flipHorizontal')
    await app.runner.run('script.record')
    expect(saved[0]).toBe('akış.lua')
    expect(saved[1]).toBe('-- SpritePad ile kaydedildi.\napp.command("sprite.size", { width = 6, height = 4, method = "nearest" })\napp.command("layer.toggleLock")\napp.command("sprite.flipHorizontal")\n')

    await app.runner.run('file.batch', { kind: 'bmp', script: 'user:akış.lua', scale: 2, loops: true })
    expect([...written.keys()]).toEqual(['a.bmp'])
    expect(decodeFile('a.bmp', written.get('a.bmp')!, '')).toMatchObject({ width: 12, height: 8 })
    expect(ui.showError).toHaveBeenCalledWith(expect.anything(), 'b.png')
    expect(app.workspace.documents).toHaveLength(1)
  })

  it('betik metni özel karakterleri doğru yazar', () => {
    const code = scriptFromSteps([{ id: 'layer.properties', args: { name: 'a "b"\n\\', end: true, list: [1, 2] } }], 'x')
    expect(code).toBe('-- x\napp.command("layer.properties", { name = "a \\"b\\"\\n\\\\", ["end"] = true, list = { 1, 2 } })\n')
  })
})
