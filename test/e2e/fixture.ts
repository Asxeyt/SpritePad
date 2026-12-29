import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test'
import { colorAt } from '../../src/core/render'
import type { Sprite } from '../../src/core/sprite'
import { decodeFile } from '../../src/io/formats'

/** Testlerin kullandığı program: gerçek pencere, geçici ayar klasörü, sahte dosya pencereleri. */
export class SpritePad {
  app!: ElectronApplication
  page!: Page
  readonly problems: string[] = []
  #isClosed = false
  readonly folder = mkdtempSync(join(tmpdir(), 'spritepad-test-'))

  constructor() {
    writeFileSync(join(this.folder, 'settings.json'), '{"language":"tr"}')
  }

  /** answerAtStart: açılışta çıkan soruya verilecek yanıt. */
  async launch({ answerAtStart }: { answerAtStart?: number } = {}): Promise<void> {
    const { ELECTRON_RENDERER_URL: _unused, ...env } = process.env as Record<string, string>
    this.app = await _electron.launch({ args: ['.'], env: { ...env, SPRITEPAD_USER_DATA: this.folder } })
    if (answerAtStart !== undefined) await this.answerDialogs({ message: answerAtStart })
    this.#isClosed = false
    this.app.on('close', () => (this.#isClosed = true))
    this.page = await this.app.firstWindow()
    this.page.on('pageerror', (error) => this.problems.push(error.message))
    this.page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) this.problems.push(message.text())
    })
    // Testler sürerken kullanıcının gerçek faresi pencerelerin üstünden geçebilir.
    await this.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setIgnoreMouseEvents(true))
    // Kullanıcının gerçek panosuna dokunulmaz.
    await this.app.evaluate(({ clipboard }) => {
      let items: Electron.ClipboardItem[] = []
      Object.assign(clipboard, { read: async () => items, write: async (next: Electron.ClipboardItem[]) => void (items = next) })
    })
    await this.page.locator('.app').waitFor()
  }

  settings(): Record<string, unknown> {
    return JSON.parse(readFileSync(join(this.folder, 'settings.json'), 'utf8'))
  }

  /** Menüdeki bir maddeyi yolundan bulur: ['Dosya', 'Yeni Sprite…'] */
  async menu(path: string[], action: 'click' | 'read' = 'click') {
    const item = await this.app.evaluate(({ Menu }, { path, action }) => {
      let items = Menu.getApplicationMenu()?.items ?? []
      let found = null
      for (const label of path) {
        found = items.find((item) => item.label === label) ?? null
        items = found?.submenu?.items ?? []
      }
      if (!found) return null
      if (action === 'click') found.click({ triggeredByAccelerator: false })
      return { enabled: found.enabled, checked: found.checked, accelerator: found.accelerator }
    }, { path, action })
    // Menü komutu arayüze ayrı bir yoldan gider; ardından basılan tuş onu geçmesin.
    if (action === 'click') {
      await this.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('new Promise((done) => setTimeout(done, 30))'))
    }
    return item
  }

  /** İşletim sisteminin pencereleri testte açılamaz; verilecek yanıt önceden belirlenir. */
  answerDialogs(answers: { save?: string; open?: string[]; message?: number }): Promise<void> {
    return this.app.evaluate(({ dialog }, answers) => {
      const log = ((globalThis as Record<string, unknown>).messages ??= []) as string[]
      Object.assign(dialog, {
        showSaveDialog: async () => ({ canceled: !answers.save, filePath: answers.save ?? '' }),
        showOpenDialog: async () => ({ canceled: !answers.open, filePaths: answers.open ?? [] }),
        showMessageBox: async (_window: unknown, options: { message: string; detail: string }) => {
          log.push(`${options.message} ${options.detail}`)
          return { response: answers.message ?? 0 }
        },
      })
    }, answers)
  }

  messages(): Promise<string[]> {
    return this.app.evaluate(() => ((globalThis as Record<string, unknown>).messages ?? []) as string[])
  }

  async newSprite(size: number, mode = 'RGB'): Promise<void> {
    await this.page.keyboard.press('ControlOrMeta+n')
    await this.page.getByLabel('Genişlik').fill(String(size))
    await this.page.getByLabel('Yükseklik').fill(String(size))
    await this.page.getByRole('dialog').getByRole('radio', { name: mode }).click()
    await this.page.getByRole('button', { name: 'Oluştur' }).click()
    await expect(this.page.getByText(`${size} × ${size} piksel`)).toBeVisible()
  }

  /** Sığdırılmış sprite'ta bir pikselin ortasının penceredeki yeri. */
  async at(size: number, x: number, y: number): Promise<{ x: number; y: number }> {
    const box = (await this.page.locator('.canvas').boundingBox())!
    const percent = await this.page.locator('.zoom-controls output').textContent()
    const scale = Number(percent!.replace('%', '')) / 100
    return {
      x: box.x + Math.round((box.width - size * scale) / 2) + (x + 0.5) * scale,
      y: box.y + Math.round((box.height - size * scale) / 2) + (y + 0.5) * scale,
    }
  }

  async drag(size: number, points: [number, number][], button: 'left' | 'right' | 'middle' = 'left'): Promise<void> {
    const [first, ...rest] = await Promise.all(points.map(([x, y]) => this.at(size, x, y)))
    await this.page.mouse.move(first.x, first.y)
    await this.page.mouse.down({ button })
    for (const point of rest) await this.page.mouse.move(point.x, point.y, { steps: 4 })
    await this.page.mouse.up({ button })
  }

  /** Çizimi (adının uzantısına göre) kaydedip dosyadaki pikselleri okur. */
  async saved(name = 'çizim.png', frame = 0): Promise<{ sprite: Sprite; at: (x: number, y: number) => string }> {
    const path = join(this.folder, name)
    rmSync(path, { force: true })
    await this.answerDialogs({ save: path })
    await this.page.keyboard.press('ControlOrMeta+Shift+s')
    await expect(this.page.locator('.modified')).toHaveCount(0)
    await expect.poll(() => { try { return readFileSync(path).length } catch { return 0 } }).toBeGreaterThan(0)
    const sprite = decodeFile(name, new Uint8Array(readFileSync(path)), 'K')
    const hex = (x: number, y: number): string => {
      const color = colorAt(sprite, sprite.frames[frame].id, { x, y })
      return color === 0 ? '-' : Buffer.from(Uint32Array.of(color).buffer).toString('hex')
    }
    return { sprite, at: hex }
  }

  async screenshot(name: string): Promise<void> {
    if (process.env.SCREENSHOTS) await this.page.screenshot({ path: join(process.env.SCREENSHOTS, `${name}.png`) })
  }

  async close(): Promise<void> {
    if (this.#isClosed) return
    const closed = this.app.waitForEvent('close')
    await this.app.evaluate(({ app }) => app.exit()).catch(() => {})
    await closed
  }
}

export const test = base.extend<{ pad: SpritePad }>({
  pad: async ({}, use) => {
    const pad = new SpritePad()
    await pad.launch()
    await use(pad)
    await pad.close()
    rmSync(pad.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    expect(pad.problems).toEqual([])
  },
})
export { expect }
