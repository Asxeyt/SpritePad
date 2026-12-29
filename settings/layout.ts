import type { MessageKey } from '../i18n'
import { DEFAULT_DOCK, findPanel, isSameDock, LEFT_HANDED_DOCK, resizeLine, TABBED_DOCK, type Dock, type PanelId } from './dock'

/** Panellerin yeri, boyu ve hangilerinin göründüğü. Çalışma alanları bunları birlikte saklar. */
export interface Layout {
  readonly dock: Dock
  /** Araçlar yanda tek başına dururken */
  readonly toolbarColumns: number
  readonly showToolbar: boolean
  readonly showToolOptions: boolean
  readonly showColorPanel: boolean
  readonly showHistory: boolean
  readonly showTimeline: boolean
  readonly showStatusBar: boolean
  readonly showPreview: boolean
  /** Önizleme penceresinin uzun kenarı, piksel */
  readonly previewSize: number
  /** Tuvalin sağ alt köşesinden uzaklığı */
  readonly previewRight: number
  readonly previewBottom: number
}

export const DEFAULT_LAYOUT: Layout = {
  dock: DEFAULT_DOCK,
  toolbarColumns: 2,
  showToolbar: true,
  showToolOptions: true,
  showColorPanel: true,
  showHistory: false,
  showTimeline: true,
  showStatusBar: true,
  showPreview: true,
  previewSize: 180,
  previewRight: 16,
  previewBottom: 16,
}

export const LAYOUT_KEYS = Object.keys(DEFAULT_LAYOUT) as (keyof Layout)[]

/** Kullanıcının adını verip sakladığı yerleşim. */
export interface UserWorkspace {
  readonly name: string
  readonly layout: Layout
}

/** Hazır çalışma alanları; varsayılandan ayrılan yanları. */
const PRESETS = {
  default: {},
  drawing: { showTimeline: false, showHistory: true },
  animation: { dock: resizeLine(DEFAULT_DOCK, 'bottom', 0, 290), previewSize: 240 },
  tabbed: { dock: TABBED_DOCK },
  leftHanded: { dock: LEFT_HANDED_DOCK },
  simple: { toolbarColumns: 1, showTimeline: false, showColorPanel: false, showStatusBar: false },
} as const satisfies Record<string, Partial<Layout>>

export const layoutOf = (values: Layout): Layout =>
  Object.fromEntries(LAYOUT_KEYS.map((key) => [key, values[key]])) as unknown as Layout

export interface WorkspaceChoice {
  readonly id: string
  readonly name: { readonly key: MessageKey } | { readonly text: string }
  readonly layout: Layout
}

export const workspaceChoices = (userWorkspaces: readonly UserWorkspace[]): WorkspaceChoice[] => [
  ...(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((id) => ({
    id, name: { key: `workspace.${id}` as const }, layout: { ...DEFAULT_LAYOUT, ...PRESETS[id] },
  })),
  ...userWorkspaces.map(({ name, layout }) => ({ id: `user:${name}`, name: { text: name }, layout })),
]

export const isSameLayout = (a: Layout, b: Layout): boolean =>
  LAYOUT_KEYS.every((key) => (key === 'dock' ? isSameDock(a.dock, b.dock) : a[key] === b[key]))

/** Panelin açık olup olmadığını tutan ayar. Karo paneli yalnızca karo katmanında görünür. */
export const PANEL_FLAGS = {
  tools: 'showToolbar', color: 'showColorPanel', timeline: 'showTimeline', history: 'showHistory',
} as const satisfies { [Panel in PanelId]?: keyof Layout }

const isOn = (layout: Layout, panel: PanelId): boolean => panel === 'tileset' || layout[PANEL_FLAGS[panel]]

/** Panel açık mı ve kendi grubunda önde mi? */
export function isInFront(layout: Layout, panel: PanelId): boolean {
  if (!isOn(layout, panel)) return false
  const place = findPanel(layout.dock, panel)
  if (!place) return false
  const { active } = layout.dock[place.side][place.line].groups[place.group]
  return active === panel || !isOn(layout, active)
}
