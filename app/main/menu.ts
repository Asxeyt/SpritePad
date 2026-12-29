import { Menu, type MenuItemConstructorOptions, type WebContents } from 'electron'
import { channels, type MenuItem } from '../shared/bridge'

/** Menüyü arayüz tarif eder; burada yalnızca Electron menüsüne çevrilir. */
export function applyMenu(items: MenuItem[], target: WebContents): void {
  const convert = (item: MenuItem): MenuItemConstructorOptions => {
    switch (item.type) {
      case 'separator':
        return { type: 'separator' }
      case 'submenu':
        return { label: item.label, submenu: item.items.map(convert) }
      case 'role':
        return { role: item.role, label: item.label }
      case 'command':
        return {
          label: item.label,
          enabled: item.enabled,
          accelerator: item.accelerator,
          registerAccelerator: false,
          type: item.mark?.kind ?? 'normal',
          checked: item.mark?.checked,
          click: (_menuItem, _window, event) => {
            // Kısayolları arayüz çalıştırır; Mac menüsü de yakalarsa komut iki kez çalışmasın.
            if (event.triggeredByAccelerator) return
            if (!target.isDestroyed()) target.send(channels.menuCommand, item.command, item.args)
          },
        }
    }
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(items.map(convert)))
}
