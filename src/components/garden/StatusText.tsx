import { relativeTime, type SeedStatus } from '../../lib/garden-status'

/** A pulsing dot for "thinking now"; still under reduced motion. */
export function ActiveDot() {
	return (
		<span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden="true">
			<span
				className="absolute inline-flex h-full w-full rounded-full motion-safe:animate-ping"
				style={{ backgroundColor: 'var(--theme-primary)', opacity: 0.6 }}
			/>
			<span className="relative inline-flex h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--theme-primary)' }} />
		</span>
	)
}

/** "thinking now", or "last thought about 2 hours ago". */
export function StatusText({ status, now }: { status: Pick<SeedStatus, 'active' | 'lastThoughtAt'>; now: number }) {
	if (status.active) {
		return (
			<span className="inline-flex items-center gap-2 font-mono text-xs" style={{ color: 'var(--theme-primary)' }}>
				<ActiveDot />
				thinking now
			</span>
		)
	}
	if (!status.lastThoughtAt) return null
	return (
		<span className="font-mono text-xs text-zinc-400">
			last thought about{' '}
			<time dateTime={status.lastThoughtAt} title={new Date(status.lastThoughtAt).toUTCString()}>
				{relativeTime(status.lastThoughtAt, now)}
			</time>
		</span>
	)
}
