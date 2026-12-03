import { Eye, EyeOff, Moon, Settings, Sun } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { usePrivacy } from '../../context/PrivacyContext'
import { useTheme } from '../../context/ThemeContext'

export function TopBar() {
  const navigate = useNavigate()
  const { theme, toggleTheme } = useTheme()
  const { privacyEnabled, togglePrivacy } = usePrivacy()

  const iconButton = 'grid size-[34px] place-items-center rounded-full text-secondary transition-[transform,background-color,color] hover:bg-app-bg hover:text-primary'

  return (
    <header className="sticky top-0 z-30 flex h-[calc(4.25rem+env(safe-area-inset-top))] items-end bg-app-bg/85 px-3 pb-2 backdrop-blur-xl">
      <div className="neo-surface flex h-[50px] w-full items-center justify-between rounded-full px-4 py-2.5">
        <button aria-label="Go to Home" className="flex items-center gap-2.5 rounded-full" onClick={() => navigate('/')} type="button">
          <svg aria-hidden="true" height="24" viewBox="0 0 24 24" width="24"><circle cx="12" cy="12" fill="none" r="8.5" stroke="var(--accent-coral)" strokeWidth="4" /><path d="m12 5.2 3.1 3.1L12 11.4 8.9 8.3 12 5.2Z" fill="var(--accent-coral)" /></svg>
          <span className="font-display text-sm font-bold uppercase tracking-[0.04em] text-primary">FlatLedger</span>
        </button>

        <div className="interactive-chrome flex items-center gap-0.5">
          <button aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} aria-pressed={theme === 'dark'} className={iconButton} onClick={toggleTheme} type="button">{theme === 'light' ? <Moon aria-hidden="true" size={17} /> : <Sun aria-hidden="true" size={17} />}</button>
          <button aria-label={privacyEnabled ? 'Show financial amounts' : 'Blur financial amounts'} aria-pressed={privacyEnabled} className={iconButton} onClick={togglePrivacy} type="button">{privacyEnabled ? <EyeOff aria-hidden="true" size={17} /> : <Eye aria-hidden="true" size={17} />}</button>
          <button aria-label="Open settings" className={iconButton} onClick={() => navigate('/settings')} type="button"><Settings aria-hidden="true" size={17} /></button>
        </div>
      </div>
    </header>
  )
}
