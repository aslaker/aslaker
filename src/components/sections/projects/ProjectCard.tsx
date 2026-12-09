import type { Project, PhaseMetadata } from '../../../types'
import { PROJECT_PHASES } from '../../../data/site-data'
import { trackPointer } from '../../../lib/pointer'

export const PHASE_COLOR_CLASSES: Record<PhaseMetadata['color'], { text: string; border: string; dot: string }> = {
  zinc: { text: 'text-zinc-400', border: 'border-zinc-500/40', dot: 'bg-zinc-400' },
  purple: { text: 'text-purple-400', border: 'border-purple-500/40', dot: 'bg-purple-400' },
  blue: { text: 'text-blue-400', border: 'border-blue-500/40', dot: 'bg-blue-400' },
  amber: { text: 'text-amber-400', border: 'border-amber-500/40', dot: 'bg-amber-400' },
  lime: { text: 'text-lime-400', border: 'border-lime-500/40', dot: 'bg-lime-400' },
  emerald: { text: 'text-emerald-400', border: 'border-emerald-500/40', dot: 'bg-emerald-400' },
}

interface ProjectCardProps {
  project: Project
  index: number
  /** True once the grid has scrolled into view; cards then rise in one after another. */
  revealed?: boolean
  onSelect?: () => void
}

export function ProjectCard({ project, index, revealed = true, onSelect }: ProjectCardProps) {
  const phaseData = PROJECT_PHASES[project.phase]
  const phase = PHASE_COLOR_CLASSES[phaseData.color]

  return (
    <div className="reveal reveal-blur flex" data-shown={revealed} style={{ transitionDelay: `${index * 90}ms` }}>
      <button
        type="button"
        onClick={onSelect}
        onPointerMove={trackPointer}
        className="spotlight-card group theme-border-faint hover:theme-border-strong hover:theme-glow-lift relative flex w-full flex-col rounded-lg border bg-zinc-950 p-5 text-left transition-[translate,box-shadow,border-color] duration-300 ease-[var(--ease-out-soft)] hover:-translate-y-1 focus-visible:-translate-y-1 sm:p-6"
      >
        {/* Scanline overlay */}
        <div className="pointer-events-none absolute inset-0 rounded-lg bg-[repeating-linear-gradient(0deg,transparent,transparent_2px,rgba(0,0,0,0.1)_2px,rgba(0,0,0,0.1)_4px)] opacity-50" />

        {/* Glow that follows the pointer */}
        <div className="spotlight-glow pointer-events-none absolute inset-0 rounded-lg opacity-0 transition-opacity duration-300 group-hover:opacity-100" />

        {/* Terminal header */}
        <div className="mb-4 flex items-center gap-2 pb-3" style={{ borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: 'rgba(var(--theme-primary-dark-rgb), 0.2)' }}>
          <div className="flex gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500/70" />
            <span className="h-2.5 w-2.5 rounded-full bg-yellow-500/70" />
            <span className="h-2.5 w-2.5 rounded-full bg-[rgba(var(--theme-primary-dark-rgb),0.7)] transition-[background-color,box-shadow] duration-200 group-hover:bg-[var(--theme-primary)] group-hover:shadow-[0_0_8px_var(--theme-primary)]" />
          </div>

          {/* The path slides up and "$ open" slides in on hover */}
          <span className="relative h-4 flex-1 overflow-hidden font-mono text-xs leading-4">
            <span
              className="block truncate transition-transform duration-300 ease-[var(--ease-out-soft)] group-hover:-translate-y-full group-focus-visible:-translate-y-full"
              style={{ color: 'rgba(var(--theme-primary-dark-rgb), 0.5)' }}
            >
              ~/projects/{project.id}
            </span>
            <span
              aria-hidden="true"
              className="absolute inset-x-0 top-0 block translate-y-full truncate transition-transform duration-300 ease-[var(--ease-out-soft)] group-hover:translate-y-0 group-focus-visible:translate-y-0"
              style={{ color: 'var(--theme-secondary)' }}
            >
              $ open {project.id} →
            </span>
          </span>

          <span className={`inline-flex shrink-0 items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] ${phase.text} ${phase.border}`}>
            <span aria-hidden="true" className="relative flex h-1.5 w-1.5">
              {phaseData.isActive && (
                <span
                  className={`absolute inset-0 rounded-full ${phase.dot}`}
                  style={{ animation: 'fx-ping 1.4s cubic-bezier(0, 0, 0.2, 1) infinite' }}
                />
              )}
              <span className={`relative h-1.5 w-1.5 rounded-full ${phase.dot}`} style={{ boxShadow: '0 0 6px currentColor' }} />
            </span>
            {phaseData.label}
          </span>
        </div>

        {/* Logo/Icon area: tilts with a little spring on hover */}
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded border border-[rgba(var(--theme-primary-dark-rgb),0.2)] bg-zinc-900 transition-[rotate,scale,border-color] duration-[450ms] ease-[var(--ease-spring)] group-hover:-rotate-6 group-hover:scale-105 group-hover:border-[var(--theme-primary)] sm:h-16 sm:w-16">
          {project.logoUrl ? (
            <img
              src={project.logoUrl}
              alt={`${project.title} logo`}
              loading="lazy"
              decoding="async"
              className="h-10 w-10 object-contain sm:h-12 sm:w-12"
            />
          ) : (
            <div className="font-mono text-xl sm:text-2xl" style={{ color: 'var(--theme-primary)' }}>
              {project.title.charAt(0)}
            </div>
          )}
        </div>

        {/* Title */}
        <h3 className="mb-3 font-mono text-base font-bold tracking-tight sm:text-lg" style={{ color: 'var(--theme-primary)' }}>
          <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">&gt; </span>
          {project.title}
          <span className="ml-1 inline-block h-4 w-2 animate-pulse" style={{ backgroundColor: 'var(--theme-primary)' }} aria-hidden="true" />
        </h3>

        {/* Short description */}
        <p className="mb-5 line-clamp-2 font-mono text-xs leading-relaxed text-zinc-300 sm:text-sm sm:leading-relaxed">
          {project.shortDescription}
        </p>

        {/* Tags */}
        <div className="mb-auto flex flex-wrap gap-2">
          {project.tags.map((tag) => (
            <span
              key={tag}
              className="rounded px-2 py-1 font-mono text-xs"
              style={{
                borderWidth: '1px',
                borderStyle: 'solid',
                borderColor: 'rgba(var(--theme-secondary-dark-rgb), 0.3)',
                backgroundColor: 'rgba(var(--theme-secondary-dark-rgb), 0.1)',
                color: 'var(--theme-secondary)',
              }}
            >
              [{tag}]
            </span>
          ))}
        </div>

        {/* Technologies */}
        <div className="mt-6 border-t border-zinc-800 pt-4">
          <div className="flex flex-wrap gap-x-1 gap-y-1">
            {project.technologies.slice(0, 4).map((tech, idx) => (
              <span
                key={tech}
                className="font-mono text-xs text-zinc-500 group-hover:text-zinc-400"
              >
                {tech}
                {idx < Math.min(project.technologies.length - 1, 3) && (
                  <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true"> | </span>
                )}
              </span>
            ))}
            {project.technologies.length > 4 && (
              <span className="font-mono text-xs text-zinc-400">
                +{project.technologies.length - 4}
              </span>
            )}
          </div>
        </div>
      </button>
    </div>
  )
}
