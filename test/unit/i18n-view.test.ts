import { describe, expect, it } from 'vitest'
import { centerView, fitZoom, MAX_ZOOM, MIN_ZOOM, stepZoom, toSpritePoint, zoomAt } from '../../src/core/view'
import { isLanguage, languageFromLocale, translator } from '../../src/i18n'
import { en } from '../../src/i18n/en'
import { tr, type MessageKey } from '../../src/i18n/tr'

describe('çeviriler', () => {
  it('iki dilde de aynı metinler ve aynı {alanlar} var', () => {
    const fields = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
    expect(Object.keys(en).sort()).toEqual(Object.keys(tr).sort())
    for (const key of Object.keys(tr) as MessageKey[]) {
      expect(tr[key].trim(), key).not.toBe('')
      expect(en[key].trim(), key).not.toBe('')
      expect(fields(en[key]), key).toEqual(fields(tr[key]))
    }
  })

  it('alanları doldurur', () => {
    expect(translator('tr')('document.untitled', { number: 2 })).toBe('Adsız 2')
    expect(translator('en')('document.untitled', { number: 2 })).toBe('Untitled 2')
  })

  it('dili sistemden seçer, bilinmeyeni kabul etmez', () => {
    expect(['tr', 'tr-TR', 'TR_tr', 'en-US', 'de'].map(languageFromLocale))
      .toEqual(['tr', 'tr', 'tr', 'en', 'en'])
    expect([isLanguage('en'), isLanguage('de'), isLanguage('toString'), isLanguage(null)])
      .toEqual([true, false, false, false])
  })
})

describe('görünüm', () => {
  const size = (width: number, height: number) => ({ width, height })

  it.each([
    [800, 600, 32, 32, 18],
    [800, 600, 800, 600, 1],
    [800, 600, 1000, 100, 1 / 2],
    [500, 500, 4096, 4096, 1 / 9],
    [0, 0, 32, 32, 1],
    [900, 900, 1, 1, MAX_ZOOM],
  ])('%sx%s alana %sx%s sprite sığar', (vw, vh, w, h, zoom) => {
    expect(fitZoom(size(vw, vh), size(w, h))).toBe(zoom)
  })

  it('basamaklarla sınırlara kadar yakınlaşır ve geri döner', () => {
    let zoom = MIN_ZOOM
    const steps = [zoom]
    while (stepZoom(zoom, 1) !== zoom) steps.push((zoom = stepZoom(zoom, 1)))
    expect(zoom).toBe(MAX_ZOOM)
    for (const expected of steps.toReversed().slice(1)) expect((zoom = stepZoom(zoom, -1))).toBe(expected)
    expect(stepZoom(41, 1)).toBe(48)
    expect(stepZoom(41, -1)).toBe(40)
  })

  it('ölçekli ekranda her piksel tam sayıda ekran noktası kaplar', () => {
    for (const ratio of [1, 1.25, 1.5, 1.75, 2]) {
      for (let zoom = 1; zoom < MAX_ZOOM; zoom = stepZoom(zoom, 1)) {
        const view = centerView(size(801, 603), size(33, 32), zoom, ratio)
        for (const value of [view.scale, view.x, view.y]) {
          expect(value * ratio).toBeCloseTo(Math.round(value * ratio), 6)
        }
      }
    }
  })

  it('yakınlaştırırken imlecin altındaki piksel değişmez', () => {
    let view = centerView(size(800, 600), size(32, 32), 10)
    const anchor = { x: 455, y: 285 }
    const before = toSpritePoint(view, anchor)
    for (let i = 0; i < 5; i++) {
      view = zoomAt(view, stepZoom(view.zoom, 1), anchor)
      expect(toSpritePoint(view, anchor)).toEqual(before)
    }
  })
})
