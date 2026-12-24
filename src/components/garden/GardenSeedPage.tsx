import type { SeedStatus } from '../../lib/garden-status'
import { GardenChrome } from './GardenChrome'
import type { GardenCard } from './GardenPage'
import { Plant, STAGE_LABELS } from './Plant'
import { StatusText } from './StatusText'
import { useGardenStatus } from './useGardenStatus'

interface GardenSeedPageProps {
	seed: GardenCard
	/** The seed's notes, rendered from its Markdown file on the server. */
	html: string
	status: SeedStatus | null
	/** Every seed's status, read on the server (the live hook refreshes it). */
	statuses: SeedStatus[]
	now: number
}

const formatDate = (date: string) =>
	new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export function GardenSeedPage({ seed, html, status: initialStatus, statuses: initial, now: initialNow }: GardenSeedPageProps) {
	const { statuses, now } = useGardenStatus(initial, initialNow)
	const status = statuses?.find((s) => s.slug === seed.slug) ?? initialStatus

	return (
		<GardenChrome>
			<article className="mx-auto max-w-3xl px-4 pb-24 pt-32 sm:px-6">
				<a
					href="/garden"
					className="group mb-8 inline-flex items-center gap-2 font-mono text-sm text-zinc-400 transition-colors hover:text-zinc-100"
				>
					<span aria-hidden="true" className="transition-transform group-hover:-translate-x-1">
						←
					</span>
					cd ~/digital-garden
				</a>

				<header className="mb-10 flex items-start gap-5">
					<Plant stage={seed.stage} active={status?.active} className="h-24 w-24 shrink-0" />
					<div className="min-w-0">
						<p className="mb-2 font-mono text-xs uppercase tracking-widest text-zinc-400">
							{STAGE_LABELS[seed.stage].plant}
							{seed.planted && <> · planted {formatDate(seed.planted)}</>}
							{seed.tended && seed.tended !== seed.planted && <> · tended {formatDate(seed.tended)}</>}
						</p>
						<h1 className="mb-3 font-heading text-3xl font-bold tracking-tight text-zinc-100 sm:text-4xl">{seed.title}</h1>
						{status && <StatusText status={status} now={now} />}
						{seed.stage === 'published' && seed.post && (
							<p className="mt-3">
								<a
									href={`/blog/${seed.post}`}
									className="font-mono text-sm underline underline-offset-4 hover:text-zinc-100"
									style={{ color: 'var(--theme-primary)' }}
								>
									Read the post →
								</a>
							</p>
						)}
					</div>
				</header>

				<div className="post-body max-w-none" dangerouslySetInnerHTML={{ __html: html }} />
			</article>
		</GardenChrome>
	)
}
