import { useInView } from '../../../hooks/useInView'
import type { Service, Intro, CTA, LocalTechLabsCallout } from '../../../types'
import { ServiceCard } from './ServiceCard'

interface ConsultingSectionProps {
  intro: Intro
  services: Service[]
  cta: CTA
  localTechLabsCallout: LocalTechLabsCallout
  onBookConsult?: () => void
  onLocalTechLabsClick?: () => void
}

export function ConsultingSection({
  intro,
  services,
  cta,
  localTechLabsCallout,
  onBookConsult,
  onLocalTechLabsClick,
}: ConsultingSectionProps) {
  const [headerRef, headerInView] = useInView<HTMLDivElement>()
  const [gridRef, gridInView] = useInView<HTMLDivElement>()
  const [ctaRef, ctaInView] = useInView<HTMLDivElement>()

  const handleBookConsult = () => {
    if (onBookConsult) {
      onBookConsult()
    } else {
      const element = document.querySelector('#contact')
      if (element) {
        element.scrollIntoView({ behavior: 'smooth' })
      }
    }
  }

  const handleLocalTechLabsClick = () => {
    if (onLocalTechLabsClick) {
      onLocalTechLabsClick()
    } else {
      window.open(localTechLabsCallout.href, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <section id="consulting" className="min-h-screen bg-zinc-950 px-4 py-24 sm:px-6 lg:px-8">
      <div className="relative mx-auto max-w-4xl">
        <div ref={headerRef} className="reveal reveal-down mb-8" data-shown={headerInView}>
          <div className="inline-block rounded bg-zinc-900/80 px-4 py-2" style={{ borderWidth: '1px', borderStyle: 'solid', borderColor: 'rgba(var(--theme-primary-dark-rgb), 0.3)' }}>
            <span className="font-mono text-sm" style={{ color: 'var(--theme-primary-dark)' }}>
              <span style={{ color: 'var(--theme-primary-darker)' }}>adam@portfolio</span>
              <span className="text-zinc-500">:</span>
              <span style={{ color: 'var(--theme-secondary)' }}>~/consulting</span>
              <span className="text-zinc-500">$ </span>
              <span className="text-zinc-300">cat services.md</span>
              <span className="ml-1 inline-block h-4 w-2 animate-pulse" style={{ backgroundColor: 'var(--theme-primary)' }} />
            </span>
          </div>
        </div>

        <div className="reveal reveal-down mb-12 delay-150" data-shown={headerInView}>
          <h2 className="mb-4 text-2xl font-medium text-zinc-100 sm:text-3xl">
            <span style={{ color: 'var(--theme-primary-darker)' }}># </span>
            {intro.headline}
          </h2>
          <p className="max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">
            {intro.body}
          </p>
        </div>

        <div ref={gridRef} className="mb-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {services.map((service, index) => (
            <ServiceCard key={service.id} service={service} index={index} revealed={gridInView} />
          ))}
        </div>

        <div ref={ctaRef}>
          <div className="reveal mb-8 text-center" data-shown={ctaInView}>
            <button
              type="button"
              onClick={handleBookConsult}
              className="btn-press group hover:theme-glow relative inline-flex items-center gap-2 overflow-hidden rounded border-none bg-[var(--theme-primary-dark)] px-8 py-4 font-mono text-sm font-medium uppercase tracking-widest text-zinc-900 hover:bg-[var(--theme-primary)]"
            >
              <div className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
              <span className="relative flex items-center gap-2">
                <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">
                  &gt;
                </span>
                {cta.text}
              </span>
            </button>
            <p className="mt-3 font-mono text-xs text-zinc-500">{cta.subtext}</p>
            <p className="mt-1 font-mono text-xs text-zinc-600 italic">
              {cta.attribution}
            </p>
            <a href="/consulting" className="mt-3 inline-block font-mono text-sm underline underline-offset-4" style={{ color: 'var(--theme-primary)' }}>
              How engagements work
            </a>
          </div>

          <div className="reveal text-center delay-150" data-shown={ctaInView}>
            <div className="inline-block rounded border border-zinc-800 bg-zinc-900/50 px-6 py-4 transition-colors duration-300 hover:border-[rgba(var(--theme-secondary-dark-rgb),0.3)]">
              <p className="mb-2 text-sm text-zinc-400">
                {localTechLabsCallout.text}
              </p>
              <button
                type="button"
                onClick={handleLocalTechLabsClick}
                className="group inline-flex items-center gap-1 font-mono text-sm transition-colors"
                style={{ color: 'var(--theme-secondary)' }}
              >
                <span className="text-zinc-400 transition-colors group-hover:text-[var(--theme-secondary-dark)]" aria-hidden="true">
                  →
                </span>
                {localTechLabsCallout.linkText}
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="ml-1 h-3 w-3 transition-transform group-hover:translate-x-0.5"
                >
                  <path d="M7 17L17 7M17 7H7M17 7V17" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          </div>

          <div className="reveal mt-12 text-center delay-300" data-shown={ctaInView}>
            <p className="font-mono text-xs text-zinc-400">
              <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">[</span>
              Ready to build something great together?
              <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">]</span>
            </p>
          </div>
        </div>
      </div>

    </section>
  )
}
