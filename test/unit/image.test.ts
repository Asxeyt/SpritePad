import { describe, expect, it } from 'vitest'
import { PixelImage, type ColorMode, type ImageDraft } from '../../src/core/image'

describe('PixelImage', () => {
  it.each<[ColorMode, number]>([
    ['rgb', 0xff8040c0],
    ['grayscale', 0xff7f],
    ['indexed', 200],
  ])('%s modunda yazılan değeri aynen okur', (mode, value) => {
    const image = PixelImage.blank(10, 10, mode).edit((draft) => draft.setPixel(3, 7, value))
    expect(image.getPixel(3, 7)).toBe(value)
    expect(image.getPixel(7, 3)).toBe(0)
  })

  it('düzenleme eski görüntüyü değiştirmez', () => {
    const before = PixelImage.blank(4, 4, 'rgb')
    before.edit((draft) => draft.setPixel(0, 0, 0xffffffff))
    expect(before.getPixel(0, 0)).toBe(0)
  })

  it('karo sınırlarının iki yanını karıştırmaz', () => {
    const points = [[63, 63], [64, 63], [63, 64], [64, 64], [129, 69]] as const
    const image = PixelImage.blank(130, 70, 'indexed').edit((draft) =>
      points.forEach(([x, y], i) => draft.setPixel(x, y, i + 1)),
    )
    points.forEach(([x, y], i) => expect(image.getPixel(x, y)).toBe(i + 1))
    expect(image.getPixel(65, 65)).toBe(0)
  })

  it('yalnızca dokunulan karoyu kopyalar', () => {
    const before = PixelImage.blank(256, 256, 'rgb').edit((draft) => {
      for (let y = 0; y < 256; y += 64) for (let x = 0; x < 256; x += 64) draft.setPixel(x, y, 1)
    })
    const after = before.edit((draft) => draft.setPixel(100, 100, 5))
    expect(after.changedBounds(before)).toEqual({ x: 64, y: 64, width: 64, height: 64 })
    expect(after.changedBounds(after)).toBeNull()
  })

  it('hiçbir piksel değişmezse aynı görüntüyü döndürür', () => {
    const image = PixelImage.blank(8, 8, 'indexed', 3)
    expect(image.edit((draft) => draft.setPixel(1, 1, 3))).toBe(image)
  })

  it('dışarı çizmeyi yok sayar, dışarıdan okumayı reddeder', () => {
    const image = PixelImage.blank(8, 8, 'rgb')
    expect(image.edit((draft) => { draft.setPixel(-1, 0, 9); draft.setPixel(8, 0, 9) })).toBe(image)
    expect(() => image.getPixel(8, 0)).toThrow(RangeError)
  })

  it('kapanmış taslağa çizmeye izin vermez', () => {
    let leaked: ImageDraft | undefined
    PixelImage.blank(2, 2, 'rgb').edit((draft) => { leaked = draft })
    expect(() => leaked!.setPixel(0, 0, 1)).toThrow()
  })
})
