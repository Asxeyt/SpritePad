import { describe, expect, it, vi } from 'vitest'
import { closeAllDocuments } from '../../src/commands/files'
import type { FileAccess } from '../../src/commands/registry'
import { rgba } from '../../src/core/color'
import { addFrame, spriteFromPixels, type NewSpriteOptions } from '../../src/core/sprite'
import { decodePng, encodePng } from '../../src/io/png'
import { fakeUi, testContext } from './helpers'

const options: NewSpriteOptions = { width: 16, height: 8, colorMode: 'indexed' }

function fakeFiles(changes: Partial<FileAccess> = {}) {
  const written = new Map<string, Uint8Array>()
  const files: FileAccess = {
    open: async () => [],
    chooseSavePath: async (name) => ({ path: `/oyun/${name}`, name }),
    write: async (file, bytes) => void written.set(file.path, bytes),
    existing: async () => [],
    writeBeside: async () => {},
    ...changes,
  }
  return { files, written }
}

describe('belgeler', () => {
  it('arayüz olmadan sprite oluşturur', async () => {
    const { workspace, runner } = testContext()
    await runner.run('file.new', options)
    expect(workspace.active?.sprite).toMatchObject(options)
    expect(workspace.active?.sprite.layers[0].name).toBe('Katman 1')
    expect(workspace.active?.isModified).toBe(false)
  })

  it('değer verilmezse arayüze sorar, vazgeçilirse açmaz', async () => {
    let answer: NewSpriteOptions | null = null
    const { workspace, runner } = testContext({ ui: fakeUi({ askNewSprite: async () => answer }) })
    await runner.run('file.new')
    expect(workspace.documents).toHaveLength(0)
    answer = options
    await runner.run('file.new')
    expect(workspace.documents).toHaveLength(1)
  })

  it('geri al ve yinele yalnızca mümkünken çalışır', async () => {
    const { workspace, runner } = testContext()
    expect(await runner.run('edit.undo')).toBe(false)
    await runner.run('file.new', options)
    expect(runner.isEnabled('edit.undo')).toBe(false)

    workspace.active!.apply('kare ekle', (sprite) => addFrame(sprite).sprite)
    expect(await runner.run('edit.undo')).toBe(true)
    expect(workspace.active!.sprite.frames).toHaveLength(1)
    expect(await runner.run('edit.redo')).toBe(true)
    expect(workspace.active!.sprite.frames).toHaveLength(2)
  })

  it('kapatınca yandaki dosyaya geçer', async () => {
    const { workspace, runner } = testContext()
    for (let i = 0; i < 3; i++) await runner.run('file.new', options)
    const [first, second, third] = workspace.documents
    workspace.activate(second.id)
    await runner.run('file.close')
    expect(workspace.active).toBe(third)
    await runner.run('file.close', { documentId: first.id })
    expect(workspace.documents).toEqual([third])
    await runner.run('file.close')
    expect(workspace.active).toBeNull()
    expect(await runner.run('file.close')).toBe(false)
  })

  it('değişikliği dinleyenlere haber verir, boş değişikliği geçmişe eklemez', async () => {
    const { workspace, runner } = testContext()
    await runner.run('file.new', options)
    const listener = vi.fn()
    workspace.subscribe(listener)
    expect(workspace.active!.apply('boş', (sprite) => sprite)).toBe(false)
    expect(listener).not.toHaveBeenCalled()
    workspace.active!.apply('kare ekle', (sprite) => addFrame(sprite).sprite)
    expect(listener).toHaveBeenCalledOnce()
  })
})

describe('açma ve kaydetme', () => {
  it('ilk kayıtta yer sorar, sonra aynı dosyaya yazar', async () => {
    const chooseSavePath = vi.fn(async () => ({ path: '/oyun/kedi.png', name: 'kedi.png' }))
    const { files, written } = fakeFiles({ chooseSavePath })
    const { workspace, runner } = testContext({ files })
    await runner.run('file.new', options)
    const document = workspace.active!
    document.apply('kare ekle', (sprite) => addFrame(sprite).sprite)
    expect(document.isModified).toBe(true)

    await runner.run('file.save')
    expect(chooseSavePath).toHaveBeenCalledWith('Adsız 1.aseprite', expect.anything())
    expect(document).toMatchObject({ isModified: false, file: { name: 'kedi.png' } })
    expect(decodePng(written.get('/oyun/kedi.png')!, 'K').width).toBe(16)

    document.undo()
    expect(document.isModified).toBe(true)
    document.redo()
    expect(document.isModified).toBe(false)

    await runner.run('file.save')
    expect(chooseSavePath).toHaveBeenCalledOnce()
    await runner.run('file.saveAs')
    expect(chooseSavePath).toHaveBeenCalledTimes(2)
  })

  it('yazma sürerken yapılan değişiklik kaydedilmiş sayılmaz', async () => {
    let finish = () => {}
    const { files } = fakeFiles({ write: () => new Promise((resolve) => (finish = resolve)) })
    const { workspace, runner } = testContext({ files })
    await runner.run('file.new', options)
    const saving = runner.run('file.save')
    await vi.waitFor(() => expect(finish).not.toBe(undefined))
    await new Promise((resolve) => setTimeout(resolve))
    workspace.active!.apply('kare ekle', (sprite) => addFrame(sprite).sprite)
    finish()
    await saving
    expect(workspace.active!.isModified).toBe(true)
  })

  it('bozuk dosyayı bildirir ama diğerlerini açar, açık dosyayı ikinci kez açmaz', async () => {
    const sprite = spriteFromPixels({ width: 2, height: 2, colorMode: 'rgb' }, 'K', () => rgba(1, 2, 3))
    const good = { file: { path: '/a.png', name: 'a.png' }, bytes: encodePng(sprite, sprite.frames[0].id) }
    const bad = { file: { path: '/b.png', name: 'b.png' }, bytes: new Uint8Array(50) }
    const ui = fakeUi()
    const { files } = fakeFiles({ open: async () => [bad, good, good] })
    const { workspace, runner } = testContext({ files, ui })
    await runner.run('file.open')
    expect(workspace.documents.map((document) => document.file?.name)).toEqual(['a.png'])
    expect(ui.showError).toHaveBeenCalledOnce()
  })

  it.each([
    ['cancel', false, 1, 0],
    ['discard', true, 0, 0],
    ['save', true, 0, 1],
  ] as const)('kaydedilmemiş çizim kapanırken “%s”', async (answer, closed, open, saved) => {
    const { files, written } = fakeFiles()
    const { workspace, runner, context } = testContext({ files, ui: fakeUi({ askSaveBeforeClose: async () => answer }) })
    await runner.run('file.new', options)
    workspace.active!.apply('kare ekle', (sprite) => addFrame(sprite).sprite)
    expect(await closeAllDocuments(context)).toBe(closed)
    expect(workspace.documents).toHaveLength(open)
    expect(written.size).toBe(saved)
  })

  it('kaydetme penceresinde vazgeçilirse belge kapanmaz', async () => {
    const { files } = fakeFiles({ chooseSavePath: async () => null })
    const { workspace, runner } = testContext({ files, ui: fakeUi({ askSaveBeforeClose: async () => 'save' }) })
    await runner.run('file.new', options)
    workspace.active!.apply('kare ekle', (sprite) => addFrame(sprite).sprite)
    await runner.run('file.close')
    expect(workspace.documents).toHaveLength(1)
  })
})

describe('fırça ve renk', () => {
  it('fırça 1 ile 64 arasında kalır', async () => {
    const { runner, editor } = testContext()
    await runner.run('brush.decrease')
    expect(editor.get().brush.size).toBe(1)
    for (let i = 0; i < 70; i++) await runner.run('brush.increase')
    expect(editor.get().brush.size).toBe(64)
  })

  it('renkleri değiştirir ve palette dolaşır, saydam sırayı atlar', async () => {
    const { runner, editor, workspace } = testContext()
    await runner.run('color.swap')
    expect(editor.get()).toMatchObject({ primary: rgba(255, 255, 255), secondary: rgba(0, 0, 0) })
    await runner.run('file.new', options)
    const { palette } = workspace.active!.sprite
    await runner.run('color.next')
    expect(editor.get().primary).toBe(palette[1])
    await runner.run('color.previous')
    expect(editor.get().primary).toBe(palette.at(-1))
  })
})
