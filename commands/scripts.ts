import { UserError } from '../i18n/user-error'
import { ask } from './forms'
import type { CommandContext, CommandGroup } from './registry'
import { scriptFromSteps } from './workflow'

const hasScripts = ({ scripts }: CommandContext): boolean => scripts !== null

/** Dosya adında bulunamayacak karakterler tireye döner. */
export const scriptFileName = (name: string): string => `${name.trim().replace(/\.lua$/i, '').replace(/[\\/:*?"<>|]|^\./g, '-')}.lua`

export const scriptCommands: CommandGroup<'script' | 'extension'> = {
  'script.run': {
    label: 'command.script.run',
    isEnabled: hasScripts,
    run: (context, { id }) => context.scripts!.run(id, context),
  },
  'script.runFile': {
    label: 'command.script.runFile',
    isEnabled: hasScripts,
    run: ({ scripts }) => scripts!.runFile(),
  },
  'script.console': {
    label: 'command.script.console',
    shortcuts: ['CmdOrCtrl+Alt+L'],
    isEnabled: hasScripts,
    run: ({ ui }) => ui?.openConsole(),
  },
  'script.record': {
    label: 'command.script.record',
    isEnabled: hasScripts,
    async run(context) {
      const { scripts, ui } = context
      const steps = scripts!.recording()
      if (!steps) {
        scripts!.setRecording(true)
        ui?.showNotice('notice.recording')
        return
      }
      scripts!.setRecording(false)
      if (steps.length === 0) {
        ui?.showNotice('notice.recordingEmpty')
        return
      }
      const values = await ask<{ name: string }>(context, undefined, {
        title: 'script.save.title',
        confirm: 'script.save',
        fields: { name: { type: 'text', label: 'form.name', hint: 'script.save.hint', value: context.t('script.recordedName') } },
      })
      if (!values) return
      if (!values.name.trim()) throw new UserError('error.badValue', { field: context.t('form.name'), value: '' })
      await scripts!.save(scriptFileName(values.name), scriptFromSteps(steps, context.t('script.recordedComment')))
      ui?.showNotice('notice.scriptSaved')
    },
  },
  'script.reload': {
    label: 'command.script.reload',
    isEnabled: hasScripts,
    run: ({ scripts }) => scripts!.reload(),
  },
  'script.openFolder': {
    label: 'command.script.openFolder',
    isEnabled: hasScripts,
    run: ({ scripts }) => scripts!.openFolder(),
  },
  'extension.install': {
    label: 'command.extension.install',
    isEnabled: hasScripts,
    run: ({ scripts }) => scripts!.installExtension(),
  },
}
