import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from './fixture'

test('eski sürüm açıkken yenisi çalıştırılınca kullanıcı uyarılır', async ({ pad }) => {
  const { app } = pad
  const userData = await app.evaluate((electron) => {
    const shown: string[] = []
    Object.assign(globalThis, { shown })
    electron.dialog.showMessageBox = (async (_window: unknown, { message }: { message: string }) => {
      shown.push(message)
      return { response: 0, checkboxChecked: false }
    }) as unknown as typeof electron.dialog.showMessageBox
    return electron.app.getPath('userData')
  })
  const newer = mkdtempSync(join(tmpdir(), 'spritepad-yeni-'))
  cpSync('out', join(newer, 'out'), { recursive: true })
  writeFileSync(join(newer, 'package.json'), JSON.stringify({ name: 'spritepad', version: '99.0.0', type: 'module', main: 'out/main/index.js' }))
  const electron = createRequire(import.meta.url)('electron') as unknown as string
  const { stdout } = await promisify(execFile)(electron, [newer], { env: { ...process.env, SPRITEPAD_USER_DATA: userData }, timeout: 20_000 })
  expect(stdout).toContain('SpritePad')
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { shown: string[] }).shown)).toHaveLength(1)
  expect((await app.evaluate(() => (globalThis as unknown as { shown: string[] }).shown))[0]).toContain('99.0.0')
})
