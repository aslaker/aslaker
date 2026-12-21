import { useEffect, useState } from 'react'
import type { Hero as HeroType, SocialLink } from '../../../types'
import { Mail, Code2 } from 'lucide-react'
import { Github, Linkedin } from '../../ui/BrandIcons'
import { decodeDuration, decodeFrame, prefersReducedMotion, typedLength } from '../../../lib/motion'
import { trackPointer } from '../../../lib/pointer'
import { ThinkingLine } from '../../garden/ThinkingLine'

interface HeroProps {
  hero: HeroType
  socialLinks?: SocialLink[]
  onPrimaryCtaClick?: () => void
  onSecondaryCtaClick?: () => void
  onSocialLinkClick?: (id: string) => void
}

const icons = {
  github: Github,
  linkedin: Linkedin,
  email: Mail,
  code: Code2,
}

// Intro timeline, in ms from page load. The name decodes while the title types,
// so the CTAs land at CONTENT_AT (the old letter-by-letter typing took ~4.2s).
const NAME_TIMING = { start: 150, step: 65 }
const TITLE_START = 600
const TITLE_STEP = 22
const OK_AT = 950
const CONTENT_AT = 1350

/** Milliseconds since the intro started, and a function that restarts it. */
function useIntroClock(end: number) {
  const [elapsed, setElapsed] = useState(0)
  const [run, setRun] = useState(0)

  useEffect(() => {
    if (prefersReducedMotion()) {
      setElapsed(end)
      return
    }
    setElapsed(0)
    const start = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const t = now - start
      setElapsed(t)
      if (t < end) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [run, end])

  return [elapsed, () => setRun((r) => r + 1)] as const
}

export function Hero({
  hero,
  socialLinks = [],
  onPrimaryCtaClick,
  onSecondaryCtaClick,
  onSocialLinkClick,
}: HeroProps) {
  const [elapsed, replay] = useIntroClock(CONTENT_AT + 200)
  const nameChars = decodeFrame(hero.name, elapsed, NAME_TIMING)
  const nameDone = elapsed >= decodeDuration(hero.name, NAME_TIMING)
  const typed = typedLength(hero.title.length, elapsed, TITLE_START, TITLE_STEP)
  const showContent = elapsed >= CONTENT_AT

  const handleSocialClick = (link: SocialLink) => {
    if (onSocialLinkClick) {
      onSocialLinkClick(link.id)
    } else {
      window.open(link.url, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <section
      onPointerMove={trackPointer}
      className="hero-spotlight relative flex min-h-screen items-center justify-center overflow-hidden bg-zinc-950"
    >
      {/* Background layers */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute inset-0 bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-950" />

        {/* Slow drifting glows */}
        <div
          className="absolute inset-0 opacity-30"
          style={{
            background: 'radial-gradient(ellipse 80% 50% at 50% 50%, rgba(var(--theme-primary-rgb), 0.15) 0%, transparent 50%)',
            animation: 'fx-drift 8s ease-in-out infinite',
          }}
        />
        <div
          className="absolute inset-0 opacity-20"
          style={{
            background: 'radial-gradient(ellipse 60% 40% at 60% 60%, rgba(var(--theme-secondary-rgb), 0.12) 0%, transparent 50%)',
            animation: 'fx-drift 12s ease-in-out infinite reverse',
          }}
        />

        {/* Dot grid, brighter under the pointer */}
        <div className="hero-dots absolute inset-0" />
        <div className="hero-dots-lit absolute inset-0" />
        <div className="hero-glow absolute inset-0" />

        {/* Scanlines for a terminal feel */}
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: 'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(var(--theme-primary-rgb), 0.5) 2px, rgba(var(--theme-primary-rgb), 0.5) 4px)',
          }}
        />

        {/* Noise texture */}
        <div
          className="absolute inset-0 opacity-[0.15]"
          style={{
            backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E")`,
          }}
        />

        {/* Vignette */}
        <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/50 via-transparent to-zinc-950/50" />
        <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/30 via-transparent to-zinc-950/60" />
      </div>

      {/* Content */}
      <div className="relative z-10 mx-auto max-w-4xl px-6 text-center">
        {/* What Adam is thinking about, live from the digital garden. Fills in after load. */}
        <ThinkingLine className="mb-6" />

        <p className="mb-8 font-mono text-sm tracking-wider" style={{ color: 'rgba(var(--theme-primary-dark-rgb), 0.75)' }}>
          <span style={{ color: 'var(--theme-secondary)' }}>&gt;</span> initializing portfolio...{' '}
          <span
            className="transition-opacity duration-300"
            style={{ color: 'var(--theme-secondary)', opacity: elapsed >= OK_AT ? 1 : 0 }}
          >
            [ ok ]
          </span>
        </p>

        {/* Name: decodes from glyphs. Click to replay the intro, hover to glitch. The replay is a
            mouse-only flourish, so it stays out of the tab order and the heading's accessible name. */}
        <h1 className="mb-4 font-mono text-5xl font-bold tracking-tight text-zinc-100 sm:text-6xl md:text-7xl lg:text-8xl">
          <span className="sr-only">{hero.name}</span>
          <button
            type="button"
            onClick={replay}
            tabIndex={-1}
            aria-hidden="true"
            className={`hero-name cursor-pointer whitespace-nowrap ${nameDone ? 'is-decoded' : ''}`}
          >
            {nameChars.map((c, i) => (
              <span
                key={i}
                data-state={c.state}
                className="decode-char transition-colors duration-200"
              >
                {c.char === ' ' ? ' ' : c.char}
              </span>
            ))}
          </button>
        </h1>

        {/* Title: the untyped part stays in place but invisible, so the line never shifts. */}
        <h2 className="text-glow-primary mb-6 min-h-12 font-mono text-xl tracking-wide sm:min-h-14 sm:text-2xl md:min-h-16 md:text-3xl" style={{ color: 'var(--theme-primary)' }}>
          {hero.title.slice(0, typed)}
          <span
            aria-hidden="true"
            className="fx-cursor ml-0.5 inline-block h-[1.1em] w-[0.6em] align-middle"
            style={{
              backgroundColor: 'var(--theme-primary)',
              visibility: elapsed >= TITLE_START ? 'visible' : 'hidden',
            }}
          />
          {/* Transparent, not opacity 0: the line then counts as painted (LCP) from the first frame. */}
          <span className="type-rest text-transparent [text-shadow:none]">{hero.title.slice(typed)}</span>
        </h2>

        <p
          className="reveal mx-auto mb-10 max-w-2xl text-lg font-light leading-relaxed text-zinc-300 sm:text-xl"
          data-shown={showContent}
        >
          {hero.tagline}
          <span className="mt-3 block font-mono text-sm text-zinc-400">{hero.location}</span>
        </p>

        {/* CTAs */}
        <div
          className="reveal mb-12 flex flex-col items-center justify-center gap-4 delay-[90ms] sm:flex-row"
          data-shown={showContent}
        >
          <button
            type="button"
            onClick={onPrimaryCtaClick}
            className="btn-press group relative overflow-hidden px-8 py-4 font-mono text-sm uppercase tracking-widest text-zinc-900 hover:theme-glow"
            style={{ backgroundColor: 'var(--theme-primary)' }}
          >
            <span
              aria-hidden="true"
              className="absolute inset-0 -translate-x-full transition-transform duration-300 ease-[var(--ease-out-soft)] group-hover:translate-x-0"
              style={{ backgroundColor: 'var(--theme-secondary)' }}
            />
            <span className="relative flex items-center gap-3">
              <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">&gt;</span>
              {hero.primaryCta.label}
              <kbd aria-hidden="true" className="rounded-sm border border-zinc-900/40 px-1.5 py-0.5 font-mono text-xs leading-none">
                ↵
              </kbd>
            </span>
          </button>

          <button
            type="button"
            onClick={onSecondaryCtaClick}
            className="btn-press btn-trace group theme-text theme-border-dim hover:theme-tint border px-8 py-4 font-mono text-sm uppercase tracking-widest"
          >
            <span className="flex items-center gap-2">
              <span style={{ color: 'var(--theme-secondary)' }} aria-hidden="true">&gt;</span>
              {hero.secondaryCta.label}
              <span aria-hidden="true" className="transition-transform duration-300 ease-[var(--ease-out-soft)] group-hover:translate-x-1">
                →
              </span>
            </span>
          </button>
        </div>

        {/* Social Links */}
        {socialLinks.length > 0 && (
          <div className="reveal flex items-center justify-center gap-4 delay-[180ms]" data-shown={showContent}>
            {socialLinks.map((link) => {
              const Icon = icons[link.icon]
              return (
                <button
                  type="button"
                  key={link.id}
                  onClick={() => handleSocialClick(link)}
                  className="btn-press hover:theme-text hover:theme-glow-soft rounded-sm p-3 text-zinc-400 hover:-translate-y-[3px]"
                  aria-label={link.platform}
                >
                  <Icon className="h-5 w-5" />
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Scroll indicator, hidden on short screens where it would sit on the CTAs */}
      <div
        aria-hidden="true"
        className="absolute bottom-8 left-1/2 z-10 -translate-x-1/2 transition-opacity delay-500 duration-700 [@media(max-height:700px)]:hidden"
        style={{ opacity: showContent ? 1 : 0 }}
      >
        <div className="flex flex-col items-center gap-2 font-mono text-xs text-zinc-400">
          <span className="tracking-widest uppercase">scroll</span>
          <span className="relative block h-10 w-[5px]">
            <span
              className="absolute left-[2px] top-0 h-full w-px"
              style={{ background: 'rgba(var(--theme-primary-rgb), 0.25)' }}
            />
            <span
              className="absolute left-0 top-0 h-[5px] w-[5px] rounded-full"
              style={{
                backgroundColor: 'var(--theme-primary)',
                boxShadow: '0 0 8px var(--theme-primary)',
                animation: 'fx-drop 1.8s cubic-bezier(0.6, 0, 0.4, 1) infinite',
              }}
            />
          </span>
        </div>
      </div>
    </section>
  )
}
