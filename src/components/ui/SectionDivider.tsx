import { Fragment } from 'react'
import { useInView } from '../../hooks/useInView'
import { useTypewriter } from '../../hooks/useTypewriter'

interface SectionDividerProps {
  toSection: string
}

/**
 * A rule between sections. When it scrolls into view the line draws out from
 * the centre, then `cd ../<section>` types itself.
 */
export function SectionDivider({ toSection }: SectionDividerProps) {
  const [ref, inView] = useInView<HTMLDivElement>()
  const segments = [
    { text: 'cd', color: 'var(--theme-primary-darker)' },
    { text: ' ../', color: '#71717a' },
    { text: toSection, color: 'var(--theme-secondary)' },
  ]
  const chars = segments.flatMap((s) => Array.from(s.text, (char) => ({ char, color: s.color })))
  const typed = useTypewriter(chars.map((c) => c.char).join(''), inView, { speed: 35, delay: 350 })

  const cursor = (
    <span className="fx-cursor" style={{ color: 'var(--theme-primary)' }}>
      _
    </span>
  )

  return (
    <div ref={ref} aria-hidden="true" className="relative overflow-hidden py-12 sm:py-16">
      {/* Line, drawn from the centre */}
      <div
        className="absolute left-0 right-0 top-1/2 h-px transition-transform duration-[900ms] ease-[var(--ease-out-soft)]"
        style={{
          background: 'linear-gradient(to right, transparent, rgba(var(--theme-primary-dark-rgb), 0.3), transparent)',
          transform: `scaleX(${inView ? 1 : 0})`,
        }}
      />

      {/* Terminal prompt. Untyped characters keep their space, so nothing shifts. */}
      <div className="relative flex justify-center">
        <div className="bg-zinc-950 px-4 sm:px-6">
          <span className="whitespace-pre font-mono text-xs">
            {chars.map((c, i) => (
              <Fragment key={i}>
                {i === typed && cursor}
                <span className={i < typed ? undefined : 'type-rest opacity-0'} style={{ color: c.color }}>
                  {c.char}
                </span>
              </Fragment>
            ))}
            {typed >= chars.length && cursor}
          </span>
        </div>
      </div>

      {/* Scanline overlay */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.02]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, transparent, transparent 4px, rgba(var(--theme-primary-rgb), 0.2) 4px, rgba(var(--theme-primary-rgb), 0.2) 8px)',
        }}
      />
    </div>
  )
}
