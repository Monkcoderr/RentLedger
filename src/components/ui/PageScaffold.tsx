import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export function PageHeader({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return (
    <header>
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-coral">{eyebrow}</p>
      <h1 className="font-display mt-2 text-[1.8rem] font-bold tracking-[-0.05em] text-primary">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-secondary">{description}</p>
    </header>
  )
}

export function EmptyState({ icon: Icon, title, description, action }: { icon: LucideIcon; title: string; description: string; action?: ReactNode }) {
  return (
    <section className="theme-surface mt-7 rounded-[1.75rem] border border-app-border bg-surface px-7 py-10 text-center shadow-sm">
      <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-coral/10 text-coral">
        <Icon aria-hidden="true" size={25} />
      </span>
      <h2 className="font-display mt-5 text-lg font-bold tracking-[-0.03em]">{title}</h2>
      <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-secondary">{description}</p>
      {action ? <div className="mt-6">{action}</div> : null}
    </section>
  )
}
