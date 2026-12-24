import type { GardenSeed } from '../../lib/garden'
import { GARDEN_STAGES } from '../../lib/garden-stages'
import { headlineStatus, type SeedStatus } from '../../lib/garden-status'
import { GardenChrome } from './GardenChrome'
import { Plant, STAGE_LABELS } from './Plant'
import { StatusText } from './StatusText'
import { useGardenStatus } from './useGardenStatus'

/** A seed as the garden page shows it (no notes). */
export type GardenCard = Omit<GardenSeed, 'body'>

interface GardenPageProps {
	seeds: GardenCard[]
	/** Status read on the server, so the page works without JavaScript. */
	statuses: SeedStatus[]
	/** When the server read it, as epoch ms. */
	now: number
}

const BED_NOTES: Record<GardenCard['stage'], string> = {
	seed: 'One sentence each. Most stay seeds.',
	growing: 'A working title and notes as they come.',
	ready: 'A title, the main point and who it is for. Next stop: a draft.',
	published: 'Became a post. The notes stay as the record.',
}

const formatDate = (date: string) =>
	new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export function GardenPage({ seeds, statuses: initial, now: initialNow }: GardenPageProps) {
	const { statuses, now } = useGardenStatus(initial, initialNow)
	const bySlug = new Map((statuses ?? initial).map((status) => [status.slug, status]))
	const headline = headlineStatus(statuses ?? initial)
	const headlineSeed = headline ? seeds.find((seed) => seed.slug === headline.slug) : undefined

	return (
		<GardenChrome>
			<div className="mx-auto max-w-6xl px-4 pb-24 pt-32 sm:px-6 lg:px-8">
				<header className="max-w-3xl">
					<p className="mb-3 font-mono text-sm" style={{ color: 'var(--theme-primary-dark)' }}>
						~/digital-garden
					</p>
					<h1 className="mb-4 font-heading text-3xl font-bold tracking-tight text-zinc-100 sm:text-4xl">Digital garden</h1>
					<p className="text-lg leading-relaxed text-zinc-300">
						Blog ideas, grown in public. Each one starts as a single sentence and grows a little at a time until it is ready to
						become a post. The plants follow each idea's stage, and the one I'm working on right now sways.
					</p>
				</header>

				{headline && headlineSeed && (
					<a
						href={`/garden/${headline.slug}`}
						className="group mt-10 flex items-center gap-5 rounded-xl border border-zinc-800 bg-zinc-900/50 p-5 transition-colors hover:border-zinc-700"
					>
						<Plant stage={headline.stage} active={headline.active} className="h-16 w-16 shrink-0" />
						<div className="min-w-0">
							<p className="mb-1 font-mono text-xs uppercase tracking-widest text-zinc-400">
								{headline.active ? 'Thinking about now' : 'Last thinking about'}
							</p>
							<p className="font-heading text-lg font-semibold text-zinc-100 group-hover:underline">{headline.title}</p>
							<StatusText status={headline} now={now} />
						</div>
					</a>
				)}

				{GARDEN_STAGES.map((stage) => {
					const bed = seeds
						.filter((seed) => seed.stage === stage)
						.sort((a, b) => {
							const sa = bySlug.get(a.slug)
							const sb = bySlug.get(b.slug)
							if (sa?.active !== sb?.active) return sa?.active ? -1 : 1
							return (sb?.lastThoughtAt ?? '').localeCompare(sa?.lastThoughtAt ?? '')
						})
					return (
						<section key={stage} aria-labelledby={`bed-${stage}`} className="mt-16">
							<div className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-zinc-800 pb-3">
								<h2 id={`bed-${stage}`} className="font-heading text-2xl font-medium text-zinc-100">
									<span aria-hidden="true" style={{ color: 'var(--theme-primary-dark)' }}>
										#{' '}
									</span>
									{STAGE_LABELS[stage].bed}
									<span className="ml-2 font-mono text-sm text-zinc-400">({bed.length})</span>
								</h2>
								<p className="text-sm text-zinc-400">{BED_NOTES[stage]}</p>
							</div>

							{bed.length === 0 ? (
								<p className="font-mono text-sm text-zinc-400">Nothing here yet.</p>
							) : (
								<ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
									{bed.map((seed) => {
										const status = bySlug.get(seed.slug)
										return (
											<li key={seed.slug}>
												<a
													href={`/garden/${seed.slug}`}
													className={`group flex h-full flex-col rounded-xl border bg-zinc-900/40 p-5 transition-colors hover:bg-zinc-900/70 ${
														status?.active ? 'theme-border' : 'border-zinc-800 hover:border-zinc-700'
													}`}
												>
													<div className="mb-4 flex items-end justify-between gap-3">
														<Plant stage={seed.stage} active={status?.active} className="h-16 w-16" />
														<span className="font-mono text-xs text-zinc-400">{STAGE_LABELS[seed.stage].plant}</span>
													</div>
													<h3 className="mb-2 font-heading text-lg font-semibold text-zinc-100 group-hover:underline">{seed.title}</h3>
													{seed.seed && <p className="mb-4 text-sm leading-relaxed text-zinc-300">{seed.seed}</p>}
													<div className="mt-auto flex flex-wrap items-center justify-between gap-2">
														{status && <StatusText status={status} now={now} />}
														{seed.planted && (
															<span className="font-mono text-xs text-zinc-400">planted {formatDate(seed.planted)}</span>
														)}
													</div>
												</a>
											</li>
										)
									})}
								</ul>
							)}
						</section>
					)
				})}
			</div>
		</GardenChrome>
	)
}
