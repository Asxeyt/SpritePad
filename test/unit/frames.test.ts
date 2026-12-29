import { describe, expect, test } from 'vitest'
import { rgba } from '../../src/core/color'
import { addTag, linkCels, moveCels, pasteFrames, tagLanes } from '../../src/core/frames'
import { PixelImage } from '../../src/core/image'
import { Playback, playbackOrder, tagAt } from '../../src/core/playback'
import { countColors, quantize } from '../../src/core/quantize'
import {
  addFrame, createSprite, duplicateFrames, drawOnCel, getCel, isLinked, putCel, type Sprite,
} from '../../src/core/sprite'
import { UserError } from '../../src/i18n/user-error'
import { Writer } from '../../src/io/binary'
import { decodeFile } from '../../src/io/formats'
import { decodeGif, encodeGif } from '../../src/io/gif'
import { lzwDecode, lzwEncode } from '../../src/io/lzw'
import { renderPictures, spriteFromImages, type Picture } from '../../src/io/pictures'
import { renderColors } from '../../src/core/render'
import { fakeUi, testContext } from './helpers'

const RED = rgba(255, 0, 0)
const dot = (sprite: Sprite, frame: number, x: number, color = RED): Sprite =>
  drawOnCel(sprite, sprite.layers[0].id, sprite.frames[frame].id, (draft) => draft.setPixel(x, 0, color))

/** Her karede bir piksel sağa giden nokta. */
function walking(frames: number, width = 8): Sprite {
  let sprite = createSprite({ width, height: 2, colorMode: 'rgb' }, 'K')
  for (let i = 1; i < frames; i++) sprite = addFrame(sprite).sprite
  for (let i = 0; i < frames; i++) sprite = dot(sprite, i, i)
  return sprite
}
/** Her karede noktanın sütunu; boşsa '.'. */
const positions = (sprite: Sprite): string =>
  sprite.frames.map(({ id }) => {
    const at = renderColors(sprite, id).findIndex((color) => color !== 0)
    return at < 0 ? '.' : String(at)
  }).join('')

describe('oynatma', () => {
  test('yönlere göre sıra', () => {
    expect(playbackOrder(1, 4, 'forward')).toEqual([1, 2, 3, 4])
    expect(playbackOrder(1, 4, 'reverse')).toEqual([4, 3, 2, 1])
    expect(playbackOrder(1, 4, 'pingpong')).toEqual([1, 2, 3, 4, 3, 2])
    expect(playbackOrder(1, 4, 'pingpongReverse')).toEqual([4, 3, 2, 1, 2, 3])
    expect(playbackOrder(2, 2, 'pingpong')).toEqual([2])
    expect(playbackOrder(0, 1, 'pingpong')).toEqual([0, 1])
  })

  test('her kare kendi süresi kadar kalır', () => {
    const durations = [100, 50, 200]
    const of = (frame: number): number => durations[frame]
    const play = new Playback({ from: 0, to: 2, direction: 'forward' }, 0, true, of)
    const seen: number[] = []
    for (let i = 0; i < 8; i++) {
      play.advance(50, of)
      seen.push(play.frame)
    }
    expect(seen).toEqual([0, 1, 2, 2, 2, 2, 0, 0])
  })

  test('döngü kapalıysa sonda durur', () => {
    const play = new Playback({ from: 0, to: 1, direction: 'forward' }, 0, false, () => 10)
    expect([play.advance(10, () => 10), play.frame, play.advance(10, () => 10), play.frame]).toEqual([true, 1, false, 1])
  })

  test('kareyi içeren en dar etiket seçilir', () => {
    const base = { direction: 'forward', repeat: 0 } as const
    let sprite = addTag(walking(6), { ...base, name: 'hepsi', from: 0, to: 5 })
    sprite = addTag(sprite, { ...base, name: 'koşu', from: 2, to: 3 })
    expect([tagAt(sprite, 3)?.name, tagAt(sprite, 4)?.name]).toEqual(['koşu', 'hepsi'])
    expect(tagLanes(sprite.tags).map((lane) => lane.length)).toEqual([1, 1])
  })
})

describe('kare ve cel taşıma', () => {
  test('cel taşınır, kopyalanır; hedefteki silinir', () => {
    const sprite = walking(4)
    const id = sprite.layers[0].id
    expect(positions(moveCels(sprite, id, 0, 1, id, 2, false))).toBe('..01')
    expect(positions(moveCels(sprite, id, 0, 1, id, 2, true))).toBe('0101')
    expect(positions(moveCels(sprite, id, 0, 1, id, 1, false))).toBe('.013')
    // Sona sığmayan cel düşer.
    expect(positions(moveCels(sprite, id, 0, 1, id, 3, true))).toBe('0120')
  })

  test('bağlı cel’ler taşınınca birbirine bağlı kalır', () => {
    let sprite = linkCels(walking(4), 1, 0, 1)
    const id = sprite.layers[0].id
    sprite = linkCels(sprite, id, 0, 1)
    sprite = moveCels(sprite, id, 0, 1, id, 2, true)
    const image = (frame: number) => getCel(sprite, id, sprite.frames[frame].id)!.imageId
    expect(image(2)).toBe(image(3))
    expect(image(2)).not.toBe(image(0))
  })

  test('yapıştırılan kareler katman adıyla eşleşir, renk modu çevrilir', () => {
    const source = walking(3)
    const pasted = pasteFrames(source, { sprite: source, from: 1, to: 2 }, 1)
    expect(positions(pasted)).toBe('01212')
    const indexed = createSprite({ width: 8, height: 2, colorMode: 'indexed' }, 'K')
    const next = pasteFrames(indexed, { sprite: source, from: 0, to: 0 }, 1)
    expect(next.layers).toHaveLength(1)
    expect(positions(next)).toBe('.0')
    expect(pasteFrames(createSprite({ width: 8, height: 2, colorMode: 'rgb' }, 'Başka'), { sprite: source, from: 0, to: 0 }, 1).layers)
      .toHaveLength(2)
  })
})

describe('kare komutları', () => {
  async function open(frames = 4) {
    const setup = testContext({ ui: fakeUi() })
    const document = setup.workspace.open(walking(frames), 'x')
    return { ...setup, document, shown: () => positions(document.sprite) }
  }

  test('çoğalt, taşı, ters çevir, sil', async () => {
    const { runner, document, shown } = await open()
    document.selectFrames(1, 2)
    await runner.run('frame.duplicate')
    expect([shown(), document.frameRange]).toEqual(['012123', { from: 3, to: 4 }])
    await runner.run('frame.moveRight')
    expect([shown(), document.frameRange]).toEqual(['012312', { from: 4, to: 5 }])
    await runner.run('frame.move', { target: 0 })
    expect([shown(), document.frameRange]).toEqual(['120123', { from: 0, to: 1 }])
    await runner.run('frame.delete')
    expect([shown(), document.frameIndex]).toEqual(['0123', 0])
    await runner.run('frame.reverse')
    expect(shown()).toBe('3210')
    document.selectFrames(0, 3)
    await runner.run('frame.delete')
    expect(shown()).toBe('3210')
  })

  test('kopyala yapıştır, bağla ve çöz', async () => {
    const { runner, document, shown } = await open(3)
    expect(runner.isEnabled('frame.paste')).toBe(false)
    await runner.run('frame.copy')
    document.activate({ frame: 2 })
    await runner.run('frame.paste')
    expect(shown()).toBe('0120')
    document.selectFrames(0, 1)
    await runner.run('cel.link')
    expect([shown(), isLinked(document.sprite, document.layerId, document.frameId)]).toEqual(['0020', true])
    await runner.run('cel.unlink')
    expect(runner.isEnabled('cel.unlink')).toBe(false)
    await runner.run('cel.clear')
    expect(shown()).toBe('..20')
  })

  test('kareler arasında uçlardan dönülür; süre seçili karelere uygulanır', async () => {
    const { runner, document } = await open(3)
    await runner.run('frame.previous')
    expect(document.frameIndex).toBe(2)
    await runner.run('frame.next')
    expect(document.frameIndex).toBe(0)
    document.selectFrames(0, 1)
    await runner.run('frame.duration', { duration: 250 })
    expect(document.sprite.frames.map(({ duration }) => duration)).toEqual([250, 250, 100])
  })

  test('etiket eklenir, düzenlenir, silinir', async () => {
    const { runner, document } = await open(4)
    const values = { name: 'yürü', from: 3, to: 2, direction: 'pingpong', repeat: 0, color: RED } as const
    await runner.run('tag.new', values)
    expect(document.sprite.tags[0]).toMatchObject({ name: 'yürü', from: 1, to: 2 })
    await runner.run('tag.edit', { id: document.sprite.tags[0].id, values: { ...values, name: 'koş' } })
    expect(document.sprite.tags[0].name).toBe('koş')
    document.activate({ frame: 1 })
    await runner.run('tag.delete')
    expect(document.sprite.tags).toEqual([])
  })
})

describe('renk azaltma', () => {
  test('renkler yetiyorsa değişmez, yetmiyorsa benzerler birleşir', () => {
    const colors = Uint32Array.of(RED, RED, rgba(250, 0, 0), rgba(0, 0, 255), 0)
    expect(quantize(countColors(colors), 3)).toHaveLength(3)
    const [a, b] = [...quantize(countColors(colors), 2)].sort((x, y) => x - y)
    expect([a & 0xff, b]).toEqual([253, rgba(0, 0, 255)])
    expect(countColors(colors).get(RED)).toBe(2)
  })
})

/** Tekrarlanabilir rastgele sayılar. */
function random(seed: number): () => number {
  return () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32
}

describe('GIF', () => {
  test('LZW her genişlikte geri açılır', () => {
    for (const bits of [2, 3, 5, 8]) {
      for (const size of [1, 2, 5, 300, 5000, 70_000]) {
        const next = random(size * bits)
        const noisy = Uint8Array.from({ length: size }, () => next() * (1 << bits))
        const flat = Uint8Array.from({ length: size }, (_, i) => (i >> 9) % (1 << bits))
        for (const data of [noisy, flat]) {
          expect(Buffer.from(lzwDecode(lzwEncode(data, bits), bits, size)).equals(Buffer.from(data))).toBe(true)
        }
      }
    }
  })

  test('animasyon renkleri ve süreleriyle geri açılır', () => {
    const sprite = walking(4)
    const loaded = decodeFile('a.gif', encodeGif(renderPictures(sprite), { loops: true }), 'K')
    expect(positions(loaded)).toBe('0123')
    expect([loaded.width, loaded.height, loaded.frames[1].duration, loaded.colorMode]).toEqual([8, 2, 100, 'indexed'])
    expect(renderColors(loaded, loaded.frames[2].id)[2]).toBe(RED)
  })

  test('255’ten çok renkli kareler kendi paletini alır', () => {
    const next = random(7)
    const pictures: Picture[] = [0, 1].map(() => ({
      width: 40, height: 40, duration: 40,
      colors: Uint32Array.from({ length: 1600 }, () => rgba(next() * 256, next() * 256, next() * 256)),
    }))
    const loaded = decodeGif(encodeGif(pictures, { loops: false }), 'K')
    expect(loaded.frames).toHaveLength(2)
    expect(countColors(renderColors(loaded, loaded.frames[0].id)).size).toBeLessThanOrEqual(255)
  })

  test('tek kare tekrar bilgisi taşımaz; döngü bilgisi yazılır', () => {
    const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1')
    expect(text(encodeGif(renderPictures(walking(2)), { loops: true }))).toContain('NETSCAPE2.0')
    expect(text(encodeGif(renderPictures(walking(2)), { loops: false }))).not.toContain('NETSCAPE2.0')
  })

  test('bozuk dosya ya açılır ya da anlaşılır hata verir', () => {
    const file = encodeGif(renderPictures(walking(4, 30)), { loops: true })
    const next = random(3)
    for (let i = 0; i < 400; i++) {
      const broken = file.slice(0, i % 3 ? undefined : next() * file.length)
      for (let k = 0; k < 3; k++) broken[Math.floor(next() * broken.length)] = next() * 256
      try {
        decodeGif(broken, 'K')
      } catch (error) {
        expect(error).toBeInstanceOf(UserError)
      }
    }
  })

  test('aynı kareler bağlı cel olur, boş kare boş kalır', () => {
    const picture = (color: number): Picture => ({ width: 1, height: 1, duration: 100, colors: Uint32Array.of(color) })
    const sprite = spriteFromImages([picture(RED), picture(RED), picture(0), picture(0), picture(RED)], 'K')
    const [layer] = sprite.layers
    const image = sprite.frames.map(({ id }) => getCel(sprite, layer.id, id)?.imageId)
    expect(image[0]).toBe(image[1])
    expect([image[2], image[3], image[4] === image[0]]).toEqual([undefined, undefined, false])
  })
})

describe('dışa aktarma', () => {
  async function exported(options: { kind: 'png' | 'sequence' | 'gif'; frames: string; scale: number }) {
    const written = new Map<string, Uint8Array>()
    const setup = testContext({
      ui: fakeUi(),
      files: {
        open: async () => [], chooseSavePath: async (name) => ({ path: `/x/${name}`, name }), existing: async () => [],
        write: async (file, bytes) => void written.set(file.name, bytes),
        writeBeside: async (_file, name, bytes) => void written.set(name, bytes),
      },
    })
    const document = setup.workspace.open(walking(12, 16), 'x')
    document.apply('x', (sprite) => addTag(sprite, { name: 'a', from: 2, to: 4, direction: 'reverse', repeat: 0 }))
    const tag = document.sprite.tags[0].id
    await setup.runner.run('file.export', { ...options, frames: options.frames.replace('TAG', String(tag)), loops: true })
    return written
  }

  test('PNG dizisi sıra numaralı, büyütülmüş dosyalar yazar', async () => {
    const files = await exported({ kind: 'sequence', frames: 'all', scale: 3 })
    expect([...files.keys()].slice(0, 2)).toEqual(['Adsız 101.png', 'Adsız 102.png'])
    expect(files.size).toBe(12)
    const second = decodeFile('a.png', files.get('Adsız 102.png')!, 'K')
    expect([second.width, second.height, positions(second)]).toEqual([48, 6, '3'])
  })

  test('GIF etiketin karelerini etiketin yönünde yazar', async () => {
    const [bytes] = (await exported({ kind: 'gif', frames: 'tag:TAG', scale: 1 })).values()
    expect(positions(decodeFile('a.gif', bytes, 'K'))).toBe('432')
  })
})

test('PNG dizisi tek animasyon olarak açılır', async () => {
  const sprite = walking(3)
  const png = await import('../../src/io/png')
  const opened = [2, 0, 1].map((i) => ({
    file: { path: `/x/yuru-${i + 1}.png`, name: `yuru-${i + 1}.png` }, bytes: png.encodePng(sprite, sprite.frames[i].id),
  }))
  const files = {
    open: async () => opened, chooseSavePath: async () => null, write: async () => {}, existing: async () => [], writeBeside: async () => {},
  }
  const { runner, workspace } = testContext({ ui: fakeUi(), files })
  await runner.run('file.open')
  expect(workspace.documents).toHaveLength(1)
  expect(positions(workspace.active!.sprite)).toBe('012')
  expect(workspace.active!.suggestedName).toBe('yuru')
})

test('putCel ile eklenen görüntü çoğaltılan karede ayrı kalır', () => {
  let sprite = walking(1)
  sprite = putCel(sprite, sprite.layers[0].id, sprite.frames[0].id, { image: PixelImage.blank(8, 2, 'rgb', 0) })
  sprite = duplicateFrames(sprite, 0, 0)
  expect(positions(dot(sprite, 1, 5))).toBe('.5')
})

test('dosya yazıcısı tampon her sınırda büyürken veri kaybetmez', () => {
  for (let start = 0; start < 9; start++) {
    const writer = new Writer().zeros(start)
    for (let i = 0; i < 5000; i++) writer.u32(i).u8(7)
    const view = new DataView(writer.finish().buffer)
    for (let i = 0; i < 5000; i++) if (view.getUint32(start + i * 5, true) !== i) expect.fail(`${start}: ${i}`)
  }
})
