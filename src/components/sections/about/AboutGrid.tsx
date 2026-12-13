import { useInView } from '../../../hooks/useInView'
import type { Interest, TTRPGInterest, BoardGamesInterest, MountainBikingInterest } from '../../../types'
import { CharacterSheetCard } from './CharacterSheetCard'
import { ScorecardCard } from './ScorecardCard'
import { TrailMapCard } from './TrailMapCard'

interface AboutGridProps {
  interests: Interest[]
  onCardHover?: (id: string) => void
  onCardClick?: (id: string) => void
  onContinueToConsulting?: () => void
}

function isTTRPGInterest(interest: Interest): interest is TTRPGInterest {
  return interest.theme === 'character-sheet'
}

function isBoardGamesInterest(interest: Interest): interest is BoardGamesInterest {
  return interest.theme === 'scorecard'
}

function isMountainBikingInterest(interest: Interest): interest is MountainBikingInterest {
  return interest.theme === 'trail-map'
}

const jumpLinkConfig: Record<string, { icon: React.ReactNode; label: string }> = {
  ttrpg: {
    label: 'RPGs',
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
        <polygon points="12,2 22,8.5 22,15.5 12,22 2,15.5 2,8.5" />
        <line x1="12" y1="2" x2="12" y2="22" />
      </svg>
    ),
  },
  'board-games': {
    label: 'Board Games',
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
        <path d="M12 2C10.5 2 9 3.5 9 5C9 6.5 10 7.5 10 7.5L7 11L4 10L3 12L6 14L5 22H19L18 14L21 12L20 10L17 11L14 7.5C14 7.5 15 6.5 15 5C15 3.5 13.5 2 12 2Z" />
      </svg>
    ),
  },
  'mountain-biking': {
    label: 'MTB',
    icon: (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="5" cy="17" r="3" />
        <circle cx="19" cy="17" r="3" />
        <path d="M12 17l-4-8 8 4-4 4z" />
      </svg>
    ),
  },
}

function JumpLinks({
  interests,
  isVisible,
}: {
  interests: Interest[]
  isVisible: boolean
}) {
  const scrollToSection = (id: string) => {
    const element = document.getElementById(`interest-${id}`)
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  return (
    <div className="reveal reveal-down mb-8 delay-200" data-shown={isVisible}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-zinc-400">jump to:</span>
        {interests.map((interest) => {
          const config = jumpLinkConfig[interest.id]
          if (!config) return null

          return (
            <button
              type="button"
              key={interest.id}
              onClick={() => scrollToSection(interest.id)}
              className="btn-press group hover:theme-border-dim hover:theme-text flex items-center gap-2 rounded border border-zinc-800 bg-zinc-900/50 px-3 py-1.5 font-mono text-xs text-zinc-400 hover:bg-zinc-900"
            >
              <span className="text-zinc-600 transition-colors group-hover:text-[var(--theme-primary-dark)]">
                {config.icon}
              </span>
              {config.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function InterestCard({
  interest,
  onHover,
  onClick,
}: {
  interest: Interest
  onHover?: () => void
  onClick?: () => void
}) {
  const [ref, inView] = useInView<HTMLDivElement>()

  const content = (() => {
    if (isTTRPGInterest(interest)) {
      return (
        <CharacterSheetCard
          interest={interest}
          revealed={inView}
          onHover={onHover}
          onClick={onClick}
        />
      )
    }

    if (isBoardGamesInterest(interest)) {
      return (
        <ScorecardCard
          interest={interest}
          onHover={onHover}
          onClick={onClick}
        />
      )
    }

    if (isMountainBikingInterest(interest)) {
      return (
        <TrailMapCard
          interest={interest}
          revealed={inView}
          onHover={onHover}
        />
      )
    }

    return null
  })()

  return (
    <div
      ref={ref}
      id={`interest-${interest.id}`}
      className="reveal reveal-blur h-full scroll-mt-24"
      data-shown={inView}
    >
      {content}
    </div>
  )
}

export function AboutGrid({
  interests,
  onCardHover,
  onCardClick,
  onContinueToConsulting,
}: AboutGridProps) {
  const [headerRef, headerInView] = useInView<HTMLDivElement>()
  const [ctaRef, ctaInView] = useInView<HTMLDivElement>()

  return (
    <section id="about" className="min-h-screen bg-zinc-950 px-4 py-24 sm:px-6 lg:px-8">
      <div className="relative mx-auto max-w-6xl">
        <h2 className="sr-only">My Interests</h2>
        <div ref={headerRef}>
          <div className="reveal reveal-down mb-8" data-shown={headerInView}>
            <div className="inline-block rounded bg-zinc-900/80 px-4 py-2" style={{ borderWidth: '1px', borderStyle: 'solid', borderColor: 'rgba(var(--theme-primary-dark-rgb), 0.3)' }}>
              <span className="font-mono text-sm" style={{ color: 'var(--theme-primary-dark)' }}>
                <span style={{ color: 'var(--theme-primary-darker)' }}>adam@portfolio</span>
                <span className="text-zinc-500">:</span>
                <span style={{ color: 'var(--theme-secondary)' }}>~/about</span>
                <span className="text-zinc-500">$ </span>
                <span className="text-zinc-300">cat interests.md</span>
                <span className="ml-1 inline-block h-4 w-2 animate-pulse" style={{ backgroundColor: 'var(--theme-primary)' }} />
              </span>
            </div>
          </div>

          <div className="reveal reveal-down mb-6 delay-150" data-shown={headerInView}>
            <p className="font-mono text-sm leading-relaxed text-zinc-400">
              <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">&gt; </span>
              Beyond the code: the human behind the engineer. Each card reveals
              a different aspect of who I am when I&apos;m not building AI systems.
            </p>
          </div>

          <JumpLinks interests={interests} isVisible={headerInView} />
        </div>

        <div className="flex flex-col gap-6">
          {interests.map((interest) => (
            <InterestCard
              key={interest.id}
              interest={interest}
              onHover={() => onCardHover?.(interest.id)}
              onClick={() => onCardClick?.(interest.id)}
            />
          ))}
        </div>

        {/* Section CTA */}
        <div ref={ctaRef} className="reveal mt-12 text-center" data-shown={ctaInView}>
          <p className="mb-6 font-mono text-xs text-zinc-400">
            <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">[</span>
            Hover over cards to explore more details
            <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">]</span>
          </p>

          {/* Transition message */}
          <p className="mb-6 font-mono text-sm text-zinc-400">
            <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">&gt; </span>
            Now that you know me, let&apos;s talk about what we can build together.
          </p>

          {/* Primary CTA */}
          <button
            onClick={onContinueToConsulting}
            type="button"
            className="btn-press group hover:theme-glow inline-flex items-center gap-2 px-6 py-3 font-mono text-sm uppercase tracking-widest text-zinc-900"
            style={{ backgroundColor: 'var(--theme-primary)' }}
          >
            <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">
              &gt;
            </span>
            Explore Services
          </button>
          <p className="mt-4">
            <a href="/about" className="font-mono text-sm underline underline-offset-4" style={{ color: 'var(--theme-primary)' }}>
              More about me
            </a>
          </p>
        </div>
      </div>

    </section>
  )
}
