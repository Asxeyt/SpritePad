import { useEffect, useRef, type ReactNode } from 'react'

/** Esc ile kapanan, odağı içinde tutan pencere. */
export function Dialog({ className = '', titleId, onCancel, children }: {
  className?: string
  titleId: string
  onCancel: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    element.querySelector<HTMLInputElement>('input:is([type="number"], [type="text"])')?.select()
    return () => element.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={`dialog ${className}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
    >
      {children}
    </dialog>
  )
}
