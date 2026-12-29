import { commands } from '../../commands'
import type { CommandId } from '../../commands/registry'
import { displayShortcut } from '../../commands/shortcuts'
import { MAX_BRUSH_SIZE } from '../../core/brush'
import { ORDERED_DITHERS } from '../../core/dither'
import { TOOLS } from '../../core/editor'
import { GRADIENT_TYPES } from '../../core/gradient'
import { toHex } from '../../core/hsv'
import { INKS } from '../../core/ink'
import { ROTATION_METHODS } from '../../core/floating'
import { canSoften, DRAWING_TOOLS, PRESSURE_MODES, SHADE_MODES, usesBrush, usesInk, type PressureMode } from '../../core/tools'
import { EDITOR_RANGES, shortcutsOf } from '../../settings'
import { SELECTION_MODES } from '../../core/mask'
import { SELECTION_TOOLS } from '../../core/selection-tools'
import { Checkbox, Choice, NumberField } from './controls'
import type { CanvasKey } from '../../settings/canvas-keys'
import { displayKey } from './held-keys'
import { Icon, type IconName } from './icons'
import { canRun, runCommand, updateEditor, useEditor, useSettings, useTranslate, useUi, useWorkspaceVersion, workspace } from './store'

export function Toolbar() {
  const t = useTranslate()
  const active = useEditor((editor) => editor.tool)
  const shortcuts = useSettings((settings) => settings.shortcuts)
  const isMac = useUi((state) => state.isMac)
  useWorkspaceVersion()
  const harmony = t('command.sprite.harmony').replace('…', '')
  const [harmonyKey] = shortcutsOf('sprite.harmony', shortcuts)

  return (
    <div className="toolbar" role="toolbar" aria-label={t('toolbar.label')}>
      {TOOLS.map((tool) => {
        const [shortcut] = shortcutsOf(`tool.${tool}`, shortcuts)
        const name = t(`tool.${tool}`)
        return (
          <button
            key={tool}
            className="tool"
            aria-label={name}
            aria-pressed={tool === active}
            title={shortcut ? `${name} (${displayShortcut(shortcut, isMac)})` : name}
            onClick={() => runCommand(`tool.${tool}`)}
          >
            <Icon name={tool} />
          </button>
        )
      })}
      <button
        className="tool action" aria-label={harmony} disabled={!canRun('sprite.harmony')} onClick={() => runCommand('sprite.harmony')}
        title={harmonyKey ? `${harmony} (${displayShortcut(harmonyKey, isMac)})` : harmony}
      >
        <Icon name="harmony" />
      </button>
    </div>
  )
}

/** Slice listesi ve düğmeleri; tuvalde üst üste binen slice'lar buradan da seçilir. */
function SliceOptions() {
  const t = useTranslate()
  useWorkspaceVersion()
  const document = workspace.active
  if (!document) return null
  const { slices } = document.sprite
  const actions: readonly (readonly [CommandId, IconName])[] = [
    ['slice.properties', 'sliders'], ['slice.delete', 'trash'], ['slice.grid', 'swatches'], ['slice.export', 'save'],
  ]
  return (
    <div className="option">
      <select
        aria-label={t('slice.list')}
        value={document.slice?.id ?? ''}
        disabled={slices.length === 0}
        onChange={(event) => (document.sliceId = event.target.value === '' ? null : Number(event.target.value))}
      >
        <option value="">{t(slices.length === 0 ? 'slice.none' : 'slice.pick')}</option>
        {slices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
      {actions.map(([id, icon]) => {
        const name = t(commands[id].label).replace('…', '')
        return (
          <button key={id} className="icon-button" aria-label={name} title={name} disabled={!canRun(id)} onClick={() => runCommand(id)}>
            <Icon name={icon} />
          </button>
        )
      })}
    </div>
  )
}

/** Tuvale özel tuşların, kullanıcının seçtiği hâlleriyle adları. */
function useKeyNames(): (id: CanvasKey) => string {
  const t = useTranslate()
  const isMac = useUi((state) => state.isMac)
  const keys = useSettings((settings) => settings.canvasKeys)
  return (id) => displayKey(keys[id], isMac, t)
}

export function ToolOptions() {
  const t = useTranslate()
  const key = useKeyNames()
  const editor = useEditor((value) => value)
  const { tool, brush, pixelPerfect, tolerance, contiguous, selectionMode, antialias, sprayRadius, sprayAmount, strength, rotation } = editor
  const isDrawing = DRAWING_TOOLS.some((item) => item === tool)
  const isCustom = brush.shape === 'custom'
  const selects = SELECTION_TOOLS.some((item) => item === tool)
  const isFreehand = tool === 'pencil' || tool === 'eraser'

  return (
    <div className="tool-options" role="group" aria-label={t('options.label')}>
      <strong>{t(`tool.${tool}`)}</strong>
      {usesBrush(tool) && (
        <>
          {!isCustom && <div className="option">
            <NumberField
              label={t('options.brushSize')}
              value={brush.size}
              range={[1, MAX_BRUSH_SIZE]}
              onChange={(size) => updateEditor({ brush: { ...brush, size } })}
            />
            <input
              type="range"
              aria-label={t('options.brushSize')}
              min={1}
              max={MAX_BRUSH_SIZE}
              value={brush.size}
              onChange={(event) => updateEditor({ brush: { ...brush, size: event.target.valueAsNumber } })}
            />
          </div>}
          <Choice
            label={t('options.brushShape')}
            value={brush.shape}
            options={[
              { value: 'circle', label: t('options.brush.circle') },
              { value: 'square', label: t('options.brush.square') },
              { value: 'custom', label: t('options.brush.custom'), title: t('options.brush.empty') },
            ]}
            onChange={(shape) => updateEditor({ brush: { ...brush, shape } })}
          />
        </>
      )}
      {usesBrush(tool) && isCustom && <CustomBrushOptions />}
      {tool === 'spray' && (
        <>
          <NumberField
            label={t('options.sprayRadius')} value={sprayRadius} range={EDITOR_RANGES.sprayRadius}
            onChange={(value) => updateEditor({ sprayRadius: value })}
          />
          <NumberField
            label={t('options.sprayAmount')} value={sprayAmount} range={EDITOR_RANGES.sprayAmount}
            onChange={(value) => updateEditor({ sprayAmount: value })}
          />
        </>
      )}
      {tool === 'shade' && (
        <>
          <Choice
            label={t('options.shadeMode')}
            value={editor.shadeMode}
            options={SHADE_MODES.map((id) => ({ value: id, label: t(`options.shadeMode.${id}`), title: t('options.shadeMode.hint') }))}
            onChange={(value) => updateEditor({ shadeMode: value })}
          />
          <NumberField
            label={t('options.shadeShift')} value={editor.shadeShift} range={EDITOR_RANGES.shadeShift}
            onChange={(value) => updateEditor({ shadeShift: value })}
          />
        </>
      )}
      {(tool === 'shade' || tool === 'blur' || tool === 'smudge' || tool === 'jumble') && (
        <NumberField
          label={t('options.strength')} value={strength} range={EDITOR_RANGES.strength}
          onChange={(value) => updateEditor({ strength: value })}
        />
      )}
      {canSoften(tool) && (
        <Checkbox label={t('options.antialias')} checked={antialias} onChange={(value) => updateEditor({ antialias: value })} />
      )}
      {tool === 'move' && (
        <Choice
          label={t('options.rotation')}
          value={rotation}
          options={ROTATION_METHODS.map((id) => ({ value: id, label: t(`options.rotation.${id}`), title: t('options.rotation') }))}
          onChange={(value) => {
            updateEditor({ rotation: value })
            const document = workspace.active
            if (!document?.floating) return
            document.floating.method = value
            document.floatingChanged()
          }}
        />
      )}
      {tool === 'slice' && <SliceOptions />}
      {isFreehand && (
        <Checkbox
          label={t('options.pixelPerfect')}
          title={t('options.pixelPerfect.hint')}
          checked={pixelPerfect}
          onChange={(value) => updateEditor({ pixelPerfect: value })}
        />
      )}
      {usesInk(tool) && <InkOptions />}
      {(isFreehand || tool === 'spray') && (
        <label className="option">
          {t('options.pressure')}
          <select value={editor.pressure} onChange={(event) => updateEditor({ pressure: event.target.value as PressureMode })}>
            {PRESSURE_MODES.map((id) => <option key={id} value={id}>{t(`options.pressure.${id}`)}</option>)}
          </select>
        </label>
      )}
      {isDrawing && tool !== 'gradient' && (
        <div className="option symmetry">
          {(['symmetryX', 'symmetryY'] as const).map((key) => {
            const name = t(key === 'symmetryX' ? 'command.symmetry.toggleX' : 'command.symmetry.toggleY')
            return (
              <button
                key={key} className="icon-button" aria-label={name} title={name} aria-pressed={editor[key]}
                onClick={() => updateEditor({ [key]: !editor[key] })}
              >
                <Icon name={key} />
              </button>
            )
          })}
        </div>
      )}
      {tool === 'gradient' && <GradientOptions />}
      {selects && (
        <Choice
          label={t('options.selectionMode')}
          value={selectionMode}
          options={SELECTION_MODES.map((mode) => ({
            value: mode, label: t(`options.selectionMode.${mode}`), title: t('options.selectionMode.hint', { add: key('addSelection'), subtract: key('subtractSelection') }),
          }))}
          onChange={(mode) => updateEditor({ selectionMode: mode })}
        />
      )}
      {(tool === 'bucket' || tool === 'magicWand' || tool === 'replaceColor') && (
        <>
          <div className="option">
            <NumberField
              label={t('options.tolerance')}
              value={tolerance}
              range={[0, 255]}
              onChange={(value) => updateEditor({ tolerance: value })}
            />
          </div>
          {tool !== 'replaceColor' && (
            <Checkbox
              label={t('options.contiguous')}
              checked={contiguous}
              onChange={(value) => updateEditor({ contiguous: value })}
            />
          )}
        </>
      )}
      {tool === 'polygonLasso' && <span className="muted">{t('options.polygon.hint', { key: key('confirm') })}</span>}
      {tool === 'move' && <MoveOptions />}
      {tool === 'eyedropper' && <span className="muted">{t('options.eyedropper.hint', { key: key('pick') })}</span>}
      {tool === 'hand' && <span className="muted">{t('options.hand.hint', { key: key('pan') })}</span>}
    </div>
  )
}

/** Yüzen parça varken açısı ve onay düğmeleri, yokken kısa bir ipucu. */
function MoveOptions() {
  const t = useTranslate()
  const key = useKeyNames()
  useWorkspaceVersion()
  const document = workspace.active
  const floating = document?.floating
  if (!floating) return <span className="muted">{t('options.move.hint', { key: key('copyMove') })}</span>
  return (
    <>
      <NumberField
        label={`${t('options.angle')} (°)`}
        value={Math.round(floating.placement.angle)}
        range={[0, 359]}
        onChange={(angle) => {
          floating.placement = { ...floating.placement, angle }
          document.floatingChanged()
        }}
      />
      <button className="button compact primary" onClick={() => document.commitFloating()}>{t('options.apply')}</button>
      <button className="button compact" onClick={() => document.cancelFloating()}>{t('options.cancel')}</button>
    </>
  )
}

function CustomBrushOptions() {
  const t = useTranslate()
  const { customBrush, brushOwnColors } = useEditor((editor) => editor)
  const userBrushes = useSettings((settings) => settings.userBrushes)
  if (!customBrush && userBrushes.length === 0) return <span className="muted">{t('options.brush.empty')}</span>
  const current = userBrushes.findIndex(({ pixels }) => JSON.stringify(pixels) === JSON.stringify(customBrush?.pixels))
  return (
    <>
      {userBrushes.length > 0 && (
        <select
          aria-label={t('options.brush.saved')}
          title={t('options.brush.saved')}
          value={current}
          onChange={(event) => {
            const { name: _, ...image } = userBrushes[Number(event.target.value)]
            updateEditor({ customBrush: image })
          }}
        >
          {current < 0 && <option value={-1}>–</option>}
          {userBrushes.map(({ name }, index) => <option key={name} value={index}>{name}</option>)}
        </select>
      )}
      <Checkbox label={t('options.brush.ownColors')} checked={brushOwnColors} onChange={(value) => updateEditor({ brushOwnColors: value })} />
      {customBrush && current < 0 && (
        <button
          className="icon-button" aria-label={t('command.brush.save').replace('…', '')} title={t('command.brush.save').replace('…', '')}
          onClick={() => runCommand('brush.save')}
        >
          <Icon name="save" />
        </button>
      )}
    </>
  )
}

function InkOptions() {
  const t = useTranslate()
  const { ink, ramp } = useEditor((editor) => editor)
  useWorkspaceVersion()
  const document = workspace.active
  const range = document?.paletteRange
  const selected = document && range ? document.sprite.palette.slice(range.from, range.to + 1) : []
  return (
    <>
      <label className="option">
        {t('options.ink')}
        <select
          value={ink}
          title={t('options.ink.hint')}
          onChange={(event) => updateEditor({ ink: event.target.value as typeof ink })}
        >
          {INKS.map((id) => <option key={id} value={id}>{t(`options.ink.${id}`)}</option>)}
        </select>
      </label>
      {ink === 'shading' && (
        <button
          className="ramp"
          disabled={selected.length < 2}
          aria-label={t('options.ramp.use')}
          title={t(selected.length < 2 ? 'notice.emptyRamp' : 'options.ramp.use')}
          onClick={() => updateEditor({ ramp: selected })}
        >
          {ramp.length < 2 ? t('options.ramp.use') : ramp.map((color, index) => <i key={index} style={{ background: toHex(color) }} />)}
        </button>
      )}
    </>
  )
}

function GradientOptions() {
  const t = useTranslate()
  const { gradientType, gradientDither } = useEditor((editor) => editor)
  return (
    <>
      <Choice
        label={t('options.gradientType')}
        value={gradientType}
        options={GRADIENT_TYPES.map((id) => ({ value: id, label: t(`options.gradientType.${id}`), title: t('options.gradient.hint') }))}
        onChange={(value) => updateEditor({ gradientType: value })}
      />
      <label className="option">
        {t('form.dither')}
        <select
          value={gradientDither}
          onChange={(event) => updateEditor({ gradientDither: event.target.value as typeof gradientDither })}
        >
          {(['none', ...ORDERED_DITHERS] as const).map((id) => <option key={id} value={id}>{t(`dither.${id}`)}</option>)}
        </select>
      </label>
    </>
  )
}
