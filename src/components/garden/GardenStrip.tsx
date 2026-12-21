import { headlineStatus, type SeedStatus } from '../../lib/garden-status'
import { Plant } from './Plant'
import { StatusText } from './StatusText'
import { useGardenStatus } from './useGardenStatus'

interface GardenStripProps {
	/** Every listed seed's status, read on the server. */
	statuses: SeedStatus[]
	now: number
}

/** A small "Growing in the garden" link at the top of the blog. */
export function GardenStrip({ statuses: initial, now: initialNow }: GardenStripProps) {
	const { statuses, now } = useGardenStatus(initial, initialNow)
	const all = statuses ?? initial
	const headline = headlineStatus(all)
	const count = all.length
	if (count === 0) return null

	return (
		<div className="mx-auto max-w-4xl px-4 pt-8 sm:px-6 lg:px-8">
			<a
				href="/garden"
				className="group flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-zinc-800 bg-zinc-900/40 px-4 py-3 transition-colors hover:border-zinc-700 hover:bg-zinc-900/70"
			>
				<Plant stage={headline?.stage ?? 'growing'} active={headline?.active} className="h-10 w-10 shrink-0" />
				<span className="font-mono text-sm text-zinc-200">
					Growing in the garden{' '}
					<span className="text-zinc-400">
						· {count} {count === 1 ? 'idea' : 'ideas'}
					</span>
				</span>
				{headline && (
					<span className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm text-zinc-400">
						<span className="truncate text-zinc-300">{headline.title}</span>
						<StatusText status={headline} now={now} />
					</span>
				)}
				<span aria-hidden="true" className="ml-auto font-mono text-sm transition-transform group-hover:translate-x-1" style={{ color: 'var(--theme-primary)' }}>
					→
				</span>
			</a>
		</div>
	)
}
