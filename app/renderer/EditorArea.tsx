import { useRef, type PointerEvent } from 'react'
import { documentName } from '../../commands/names'
import type { PaneNode, Split } from '../../core/panes'
import { CanvasView } from './canvas/CanvasView'
import { dragDocument } from './document-drag'
import { closeEditor, resizeEditors, useEditors } from './editors'
import { Icon } from './icons'
import { useTranslate, workspace } from './store'

/** Tuvalin durduğu yer; bölündüyse iç içe bölmeler. */
export function EditorArea() {
  const root = useEditors((state) => state.root)
  return <EditorNode node={root} />
}

function EditorNode({ node }: { node: PaneNode }) {
  const t = useTranslate()
  const { root, activeId } = useEditors()
  if (node.type === 'split') return <SplitView split={node} />
  const document = workspace.documents.find(({ id }) => id === node.documentId)
  if (!document) return null
  const name = documentName(document, t)
  return (
    <section className={node.id === activeId && root !== node ? 'pane active' : 'pane'} data-pane={node.id} aria-label={name}>
      {root !== node && (
        <header>
          <span title={t('document.tabHint')} onPointerDown={(event) => dragDocument(event, document.id, name)}>{name}</span>
          <button className="icon-button small" aria-label={t('editors.close', { name })} title={t('command.view.closeEditor')} onClick={() => closeEditor(node.id)}>
            <Icon name="close" />
          </button>
        </header>
      )}
      {/* Anahtar, dosya değişince tuvalin baştan kurulmasını sağlar. */}
      <CanvasView key={document.id} document={document} paneId={node.id} />
    </section>
  )
}

function SplitView({ split: { id, direction, ratio, children } }: { split: Split }) {
  const t = useTranslate()
  const container = useRef<HTMLDivElement>(null)
  const isRow = direction === 'row'
  const drag = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.buttons !== 1 || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const { left, top, width, height } = container.current!.getBoundingClientRect()
    resizeEditors(id, isRow ? (event.clientX - left) / width : (event.clientY - top) / height)
  }
  return (
    <div ref={container} className={`split ${direction}`}>
      <div className="split-part" style={{ flexGrow: ratio }}><EditorNode node={children[0]} /></div>
      <div
        className="splitter"
        role="separator"
        aria-orientation={isRow ? 'vertical' : 'horizontal'}
        aria-label={t('editors.resize')}
        aria-valuenow={Math.round(ratio * 100)}
        tabIndex={0}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={drag}
        onDoubleClick={() => resizeEditors(id, 0.5)}
        onKeyDown={(event) => {
          const step = { ArrowLeft: -0.02, ArrowUp: -0.02, ArrowRight: 0.02, ArrowDown: 0.02 }[event.key]
          if (!step) return
          event.preventDefault()
          event.stopPropagation()
          resizeEditors(id, ratio + step)
        }}
      />
      <div className="split-part" style={{ flexGrow: 1 - ratio }}><EditorNode node={children[1]} /></div>
    </div>
  )
}
