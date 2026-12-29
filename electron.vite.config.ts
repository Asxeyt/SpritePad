import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

const root = import.meta.dirname

/** Yayın sürümünde dışarıdan kod ve içerik yüklenmesini engeller; Lua için WebAssembly açıktır. */
const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'" },
      injectTo: 'head-prepend',
    },
  ],
}

export default defineConfig({
  main: {
    // fflate'in Node sürümü kendi require'ını tanımlar ve paketleyicininkiyle çakışır.
    resolve: { alias: { fflate: 'fflate/browser' } },
    build: { rollupOptions: { input: { index: resolve(root, 'src/app/main/index.ts'), cli: resolve(root, 'src/app/main/cli.ts') } } },
  },
  preload: {
    build: {
      rollupOptions: {
        input: resolve(root, 'src/app/preload/index.ts'),
        // Korumalı (sandbox) preload yalnızca CommonJS olarak yüklenir.
        output: { format: 'cjs', entryFileNames: 'index.cjs' },
      },
    },
  },
  renderer: {
    root: resolve(root, 'src/app/renderer'),
    // Kullanılan açık kaynak paketler, lisans metinlerinin programla birlikte verilmesini ister.
    build: { license: { fileName: 'licenses.md' }, rollupOptions: { input: resolve(root, 'src/app/renderer/index.html') } },
    plugins: [react(), contentSecurityPolicy],
  },
})
