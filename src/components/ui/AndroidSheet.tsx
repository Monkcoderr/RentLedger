import { X } from 'lucide-react'
import { Drawer } from 'vaul'
import { type FocusEvent, type ReactNode, useEffect, useRef, useState } from 'react'

interface AndroidSheetProps {
  id: string
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children: ReactNode
}

export function AndroidSheet({ id, open, onOpenChange, title, description, children }: AndroidSheetProps) {
  const token = useRef(`${id}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  const pushed = useRef(false)
  const openRef = useRef(open)
  const changeRef = useRef(onOpenChange)
  const focusTimer = useRef<number | null>(null)
  const [viewportHeight, setViewportHeight] = useState<number | null>(null)

  openRef.current = open
  changeRef.current = onOpenChange

  useEffect(() => {
    const handlePopState = () => {
      if (!pushed.current) return
      const state = window.history.state as { flatledgerSheet?: string } | null
      if (state?.flatledgerSheet === token.current) return
      pushed.current = false
      if (openRef.current) changeRef.current(false)
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    if (open && !pushed.current) {
      window.history.pushState({ ...(window.history.state ?? {}), flatledgerSheet: token.current, sheet: id }, '')
      pushed.current = true
      return
    }
    if (!open && pushed.current) {
      const state = window.history.state as { flatledgerSheet?: string } | null
      pushed.current = false
      if (state?.flatledgerSheet === token.current) window.history.back()
    }
  }, [id, open])

  useEffect(() => {
    if (!open) {
      setViewportHeight(null)
      return
    }
    const visualViewport = window.visualViewport
    if (!visualViewport) return
    const updateHeight = () => setViewportHeight(Math.max(240, Math.floor(visualViewport.height - 16)))
    updateHeight()
    visualViewport.addEventListener('resize', updateHeight)
    visualViewport.addEventListener('scroll', updateHeight)
    return () => {
      visualViewport.removeEventListener('resize', updateHeight)
      visualViewport.removeEventListener('scroll', updateHeight)
    }
  }, [open])

  useEffect(() => () => {
    if (focusTimer.current !== null) window.clearTimeout(focusTimer.current)
  }, [])

  function keepFocusedFieldVisible(event: FocusEvent<HTMLDivElement>) {
    const target = event.target
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return
    if (focusTimer.current !== null) window.clearTimeout(focusTimer.current)
    focusTimer.current = window.setTimeout(() => {
      if (document.activeElement === target) target.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }, 120)
  }

  return (
    <Drawer.Root dismissible handleOnly modal onOpenChange={onOpenChange} open={open} repositionInputs={false} shouldScaleBackground={false}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]" />
        <Drawer.Content
          aria-describedby={description ? `${id}-description` : undefined}
          className="theme-surface fixed inset-x-0 bottom-0 z-[60] mx-auto flex w-full max-w-[480px] flex-col rounded-t-[28px] border border-b-0 border-app-border bg-surface outline-none"
          style={{ maxHeight: viewportHeight !== null ? `${viewportHeight}px` : '88dvh' }}
        >
          <header className="shrink-0 px-5 pb-3 pt-3">
            <Drawer.Handle aria-label="Drag to close sheet" className="mx-auto h-1.5 w-11 rounded-full bg-secondary/30" />
            <div className="mt-4 flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <Drawer.Title className="font-display text-xl font-bold tracking-[-0.04em] text-primary">{title}</Drawer.Title>
                {description ? <Drawer.Description className="mt-1.5 text-sm leading-5 text-secondary" id={`${id}-description`}>{description}</Drawer.Description> : null}
              </div>
              <button aria-label="Close sheet" className="grid size-10 shrink-0 place-items-center rounded-full bg-app-bg text-secondary" onClick={() => onOpenChange(false)} type="button"><X size={18} /></button>
            </div>
          </header>
          <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2" data-vaul-no-drag onFocusCapture={keepFocusedFieldVisible}>
            {children}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  )
}
