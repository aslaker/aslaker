import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { NavigationItem, SocialLink } from '../../types'
import { THEME_OPTIONS, useTheme } from '../../context/ThemeContext'
import { contactEmail } from '../../data/site-data'
import { fuzzyMatch, prefersReducedMotion } from '../../lib/motion'

interface PaletteCommand {
  id: string
  label: string
  hint?: string
  /** Not listed by default; shown once the query is a prefix of the label, two characters or more. */
  hidden?: boolean
  run: () => void
}

interface LogLine {
  id: number
  text: string
  tone: 'muted' | 'ok' | 'error'
}

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  navigationItems: NavigationItem[]
  socialLinks?: SocialLink[]
  onNavigate: (href: string) => void
  onBookCall?: () => void
}

const SPARK_GLYPHS = ['✦', '+', '*', '>', '_', '{', '}', '#', '✦', '+', '/', '*']
const LOG_LIMIT = 4

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable
}

/** Commands shown for a query: the sudo egg on its own, everything for help, else matches. */
export function filterCommands(commands: PaletteCommand[], query: string): PaletteCommand[] {
  const q = query.trim().toLowerCase()
  if (!q || q === 'help') return commands.filter((c) => !c.hidden)
  return commands.filter((c) => (c.hidden ? q.length >= 2 && c.label.startsWith(q) : fuzzyMatch(c.label, q)))
}

/**
 * A command menu dressed as a shell. Opens with ⌘K, Ctrl+K or "/", jumps to
 * sections, copies the email, switches theme, and hides `sudo hire adam`.
 */
export function CommandPalette({
  open,
  onOpenChange,
  navigationItems,
  socialLinks = [],
  onNavigate,
  onBookCall,
}: CommandPaletteProps) {
  const { currentTheme, setTheme } = useTheme()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const [log, setLog] = useState<LogLine[]>([])
  const [burst, setBurst] = useState<0 | 1 | 2>(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const lineId = useRef(0)
  const listId = useId()

  const later = (fn: () => void, ms: number) => {
    timersRef.current.push(setTimeout(fn, ms))
  }

  const say = useCallback((text: string, tone: LogLine['tone'] = 'muted') => {
    lineId.current += 1
    const line = { id: lineId.current, text, tone }
    setLog((prev) => [...prev, line].slice(-LOG_LIMIT))
  }, [])

  const close = useCallback(() => onOpenChange(false), [onOpenChange])

  // Global shortcuts. "/" only opens when the reader isn't typing somewhere.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const otherModalOpen = !open && document.querySelector('[aria-modal="true"]') !== null
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (otherModalOpen) return
        e.preventDefault()
        onOpenChange(!open)
      } else if (e.key === '/' && !open && !otherModalOpen && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault()
        onOpenChange(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  // Focus the prompt on open; give focus back (without scrolling) on close.
  useEffect(() => {
    if (open) {
      restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setQuery('')
      setSelected(0)
      inputRef.current?.focus()
      return
    }
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
    setBurst(0)
    restoreFocusRef.current?.focus({ preventScroll: true })
    restoreFocusRef.current = null
  }, [open])

  useEffect(() => () => timersRef.current.forEach(clearTimeout), [])

  const bookCall = useCallback(() => {
    close()
    // Let the palette unmount first so the booking modal can take focus.
    setTimeout(() => (onBookCall ? onBookCall() : onNavigate('#contact')), 0)
  }, [close, onBookCall, onNavigate])

  const commands = useMemo<PaletteCommand[]>(() => {
    const themeIndex = THEME_OPTIONS.findIndex((t) => t.id === currentTheme.id)
    const nextTheme = THEME_OPTIONS[(themeIndex + 1) % THEME_OPTIONS.length]
    const applyTheme = (theme: (typeof THEME_OPTIONS)[number]) => {
      setTheme(theme)
      say(`theme → ${theme.name.toLowerCase()}`, 'ok')
    }

    return [
      ...navigationItems.map((item) => ({
        id: `goto-${item.href}`,
        label: `goto ${item.label.toLowerCase()}`,
        hint: item.href,
        run: () => {
          close()
          onNavigate(item.href)
        },
      })),
      { id: 'book', label: 'book a call', hint: '30 min', run: bookCall },
      {
        id: 'copy-email',
        label: 'copy email',
        hint: contactEmail,
        run: () => {
          // navigator.clipboard is missing outside secure contexts; that lands in catch too.
          Promise.resolve()
            .then(() => navigator.clipboard.writeText(contactEmail))
            .then(() => say(`✓ copied ${contactEmail}`, 'ok'))
            .catch(() => say(`✗ clipboard blocked. The address is ${contactEmail}`, 'error'))
        },
      },
      { id: 'theme-next', label: 'theme next', hint: `→ ${nextTheme.name.toLowerCase()}`, run: () => applyTheme(nextTheme) },
      ...THEME_OPTIONS.map((theme) => ({
        id: `theme-${theme.id}`,
        label: `theme ${theme.id}`,
        hint: theme.description,
        hidden: true,
        run: () => applyTheme(theme),
      })),
      ...socialLinks.map((link) => ({
        id: `open-${link.id}`,
        label: link.id === 'source' ? 'view source' : `open ${link.platform.toLowerCase()}`,
        hint: link.url.replace(/^https?:\/\//, ''),
        run: () => {
          window.open(link.url, '_blank', 'noopener,noreferrer')
          close()
        },
      })),
      { id: 'clear', label: 'clear', hidden: true, run: () => setLog([]) },
      { id: 'exit', label: 'exit', hidden: true, run: close },
      {
        id: 'sudo',
        label: 'sudo hire adam',
        hint: 'needs password',
        hidden: true,
        run: () => {
          const prompt = '[sudo] password for visitor: '
          if (prefersReducedMotion()) {
            say(`${prompt}••••••`)
            say('✓ access granted. Opening Book a Call…', 'ok')
            later(bookCall, 700)
            return
          }
          say(prompt)
          for (let i = 1; i <= 6; i++) {
            later(() => {
              setLog((prev) => {
                const next = [...prev]
                const last = next[next.length - 1]
                if (last) next[next.length - 1] = { ...last, text: prompt + '•'.repeat(i) }
                return next
              })
            }, i * 110)
          }
          later(() => {
            say('✓ access granted. Opening Book a Call…', 'ok')
            setBurst(1)
          }, 900)
          later(() => setBurst(2), 940)
          later(bookCall, 1700)
        },
      },
    ]
  }, [navigationItems, socialLinks, currentTheme, setTheme, say, close, onNavigate, bookCall])

  const visible = filterCommands(commands, query)
  const active = Math.min(selected, Math.max(0, visible.length - 1))
  const optionId = (i: number) => `${listId}-option-${i}`

  useEffect(() => {
    if (!open) return
    document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' })
  }, [active, open])

  const run = (command: PaletteCommand) => {
    setQuery('')
    setSelected(0)
    command.run()
  }

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelected((active + 1) % Math.max(1, visible.length))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected((active - 1 + visible.length) % Math.max(1, visible.length))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (visible[active]) run(visible[active])
      else if (query.trim()) {
        say(`zsh: command not found: ${query.trim()}`, 'error')
        setQuery('')
      }
    } else if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Tab') {
      // The prompt is the only stop in the dialog; keep focus here.
      e.preventDefault()
    }
  }

  if (!open) return null

  const toneClass = { muted: 'text-zinc-400', ok: 'theme-text', error: 'text-red-400' }

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]">
      <div aria-hidden="true" className="absolute inset-0 bg-zinc-950/70 backdrop-blur-sm" onClick={close} />

      <div className="relative w-full max-w-xl">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          className="relative overflow-hidden rounded-xl border bg-zinc-900/95"
          style={{
            borderColor: 'rgba(var(--theme-primary-rgb), 0.4)',
            boxShadow: '0 40px 90px -30px rgba(0, 0, 0, 0.9), 0 0 48px rgba(var(--theme-primary-rgb), 0.12)',
            animation: 'fx-palette-in 0.28s var(--ease-out-soft) both',
          }}
        >
          {/* Title bar */}
          <div className="flex items-center gap-2.5 border-b border-zinc-800 px-4 py-3 font-mono text-xs text-zinc-400">
            <span aria-hidden="true" className="flex gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-red-500/70" />
              <span className="h-2.5 w-2.5 rounded-full bg-yellow-500/70" />
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: 'var(--theme-primary)' }} />
            </span>
            <span className="flex-1">~/adamslaker.dev · zsh</span>
            <kbd className="rounded border border-zinc-700 px-1.5 py-0.5 text-[11px]">esc</kbd>
          </div>

          {/* Prompt */}
          {/* The prompt row's underline lights up as the focus indicator instead of an outline box. */}
          <div className="flex items-center gap-3 border-b border-zinc-800 px-4 py-3.5 transition-colors focus-within:border-[rgba(var(--theme-primary-rgb),0.6)]">
            <span aria-hidden="true" className="theme-text font-mono text-lg">$</span>
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-label="Command"
              aria-expanded={visible.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={visible.length > 0 ? optionId(active) : undefined}
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setSelected(0)
              }}
              onKeyDown={onInputKeyDown}
              placeholder="type a command, or try help"
              className="min-w-0 flex-1 bg-transparent font-mono text-base text-zinc-100 placeholder:text-zinc-500"
              style={{ caretColor: 'var(--theme-primary)', outline: 'none' }}
            />
            <span className="font-mono text-[11px] text-zinc-400">
              {visible.length} {visible.length === 1 ? 'match' : 'matches'}
            </span>
          </div>

          {/* Commands */}
          <ul id={listId} role="listbox" aria-label="Commands" className="max-h-72 overflow-y-auto p-2">
            {visible.map((command, i) => {
              const isActive = i === active
              return (
                <li
                  key={command.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={isActive}
                  onClick={() => run(command)}
                  onMouseMove={() => setSelected(i)}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 font-mono text-sm transition-colors duration-150 ${
                    isActive ? 'text-zinc-100' : 'text-zinc-300'
                  }`}
                  style={{ backgroundColor: isActive ? 'rgba(var(--theme-primary-rgb), 0.1)' : undefined }}
                >
                  <span
                    aria-hidden="true"
                    className="theme-text w-2.5 transition-[opacity,translate] duration-200 ease-[var(--ease-out-soft)]"
                    style={{ opacity: isActive ? 1 : 0, translate: isActive ? '0' : '-6px' }}
                  >
                    ›
                  </span>
                  <span className="flex-1">{command.label}</span>
                  {command.hint && <span className="truncate text-xs text-zinc-400">{command.hint}</span>}
                </li>
              )
            })}
          </ul>
          {visible.length === 0 && (
            <p className="px-5 pb-3 font-mono text-sm text-zinc-400">
              zsh: no match. Try <span className="theme-text">help</span>.
            </p>
          )}

          {/* Output */}
          <div role="log" aria-live="polite" className="min-h-[5.5rem] border-t border-zinc-800 bg-zinc-950/60 px-4 py-3 font-mono text-xs leading-relaxed">
            {log.length === 0 ? (
              <p className="text-zinc-400">&gt; jump around, copy my email, or switch the theme.</p>
            ) : (
              log.map((line) => (
                <p key={line.id} className={toneClass[line.tone]} style={{ animation: 'fx-line-in 0.25s var(--ease-out-soft) both' }}>
                  {line.text}
                </p>
              ))
            )}
          </div>

          {/* Hints */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-800 px-4 py-2.5 font-mono text-[11px] text-zinc-400">
            <span>↑↓ navigate</span>
            <span>↵ run</span>
            <span className="mr-auto">esc close</span>
            <span>
              psst: try <span style={{ color: 'var(--theme-secondary)' }}>sudo</span>
            </span>
          </div>
        </div>

        {/* Spark burst for the sudo easter egg */}
        {burst > 0 && (
          <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-0 w-0">
            {SPARK_GLYPHS.map((glyph, i) => {
              const angle = (i / SPARK_GLYPHS.length) * Math.PI * 2
              const distance = 150 + (i % 3) * 40
              const out = burst === 2
              return (
                <span
                  key={i}
                  className="absolute -left-2 -top-3 font-mono text-xl font-bold"
                  style={{
                    color: i % 2 ? 'var(--theme-secondary)' : 'var(--theme-primary)',
                    textShadow: '0 0 10px currentColor',
                    opacity: out ? 0 : 1,
                    transform: out
                      ? `translate(${Math.round(Math.cos(angle) * distance * 1.6)}px, ${Math.round(Math.sin(angle) * distance)}px) rotate(${i % 2 ? 90 : -90}deg)`
                      : 'none',
                    transition: out ? 'transform 0.9s var(--ease-out-soft), opacity 0.9s ease-in' : 'none',
                  }}
                >
                  {glyph}
                </span>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
