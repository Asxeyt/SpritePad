import { LuaFactory } from 'wasmoon'
import type { CommandContext, CommandTable } from '../commands/registry'
import { UserError } from '../i18n/user-error'
import { createHost, type Clock, type ScriptOptions } from './host'
import prelude from './prelude.lua?raw'

/** Betikteki hata. İletisi satır numarasıyla birlikte olduğu gibi gösterilir. */
export class ScriptError extends UserError {
  constructor(name: string, problem: string) {
    super('error.script', { name, problem })
  }
}

// io, os, debug ve package yok: betik bilgisayardaki dosyalara ve programlara ulaşamaz.
const LIBRARIES = ['_G', 'coroutine', 'table', 'string', 'utf8', 'math', 'debug']

export type ScriptRunner = (options: ScriptOptions, context: CommandContext, seconds: number) => Promise<void>

/** wasmPath: wasmoon'un glue.wasm dosyasının yeri. Verilmezse wasmoon onu internetten indirmeye kalkar. */
export function scriptRunner(table: CommandTable, wasmPath: string): ScriptRunner {
  let factory: LuaFactory | null = null

  return async (options, context, seconds) => {
    factory ??= new LuaFactory(wasmPath)
    const lua = await factory.createEngine({ openStandardLibs: false, injectObjects: false, enableProxy: false })
    const thread = lua.global.newThread()
    let deadline = 0
    const start = (left: number): void => {
      deadline = Date.now() + left
      thread.setTimeout(undefined)
      thread.setTimeout(deadline)
    }
    const clock: Clock = {
      isExpired: () => Date.now() > deadline,
      async pause(work) {
        const left = deadline - Date.now()
        deadline = Infinity
        try {
          return await work
        } finally {
          start(left)
        }
      },
    }
    const { host, flush } = createHost(table, context, options, clock)
    let problem: unknown
    try {
      for (const library of LIBRARIES) lua.global.loadLibrary(library as never)
      lua.global.set('__host', host)
      lua.global.set('__params', { ...options.params })
      lua.global.set('__modules', { ...options.modules })
      thread.loadString(prelude, '@prelude')
      thread.runSync()

      await context.workspace.group(options.name, async () => {
        lua.global.set('__code', options.code)
        lua.global.set('__name', options.name)
        thread.loadString('local code, name = __code, __name __code, __name = nil, nil return __run(code, name)', '@prelude')
        start(seconds * 1000)
        try {
          ;[problem] = await thread.run()
        } catch (error) {
          problem = clock.isExpired() ? '' : error instanceof Error ? error.message : String(error)
        }
        if (clock.isExpired()) throw new UserError('error.scriptTimeout', { name: options.name, seconds })
        if (problem !== undefined && problem !== null) throw new ScriptError(options.name, String(problem))
        flush()
      })
    } finally {
      lua.global.close()
    }
  }
}
