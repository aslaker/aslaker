import { headlineStatus, relativeTime } from '../../lib/garden-status'
import { ActiveDot } from './StatusText'
import { useGardenStatus } from './useGardenStatus'

/**
 * The home page's one line about what Adam is thinking about, from the live
 * garden status. The home page is prerendered, so this fills in after load;
 * it reserves room for two lines where it can wrap (one from md up), so nothing below it moves.
 */
export function ThinkingLine({ className = '' }: { className?: string }) {
	const { statuses, now } = useGardenStatus()
	const status = statuses ? headlineStatus(statuses) : null

	return (
		<p className={`min-h-8 sm:min-h-10 md:min-h-5 font-mono text-xs tracking-wide sm:text-sm ${className}`}>
			{status && (
				<a
					href={`/garden/${status.slug}`}
					className="group inline-flex items-center gap-2 text-zinc-400 transition-colors hover:text-zinc-200"
					style={{ animation: 'fx-line-in 400ms var(--ease-out-soft) both' }}
				>
					{status.active ? (
						<>
							<ActiveDot />
							<span>
								Adam's actively thinking about{' '}
								<span className="underline decoration-dotted underline-offset-4" style={{ color: 'var(--theme-primary)' }}>
									{status.title}
								</span>
							</span>
						</>
					) : (
						<span>
							Adam was last thinking about{' '}
							<span className="underline decoration-dotted underline-offset-4 group-hover:text-zinc-100">{status.title}</span>
							{status.lastThoughtAt && <> {relativeTime(status.lastThoughtAt, now)}</>}
						</span>
					)}
				</a>
			)}
		</p>
	)
}
