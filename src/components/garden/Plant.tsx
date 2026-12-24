import type { GardenStage } from '../../lib/garden-stages'

/** What each stage looks like as a plant. */
export const STAGE_LABELS: Record<GardenStage, { plant: string; bed: string }> = {
	seed: { plant: 'seed', bed: 'Seeds' },
	growing: { plant: 'sprouting', bed: 'Sprouting' },
	ready: { plant: 'budding', bed: 'Budding' },
	published: { plant: 'bloomed', bed: 'Bloomed' },
}

interface PlantProps {
	stage: GardenStage
	/** Someone is thinking about it right now: it sways and glows. */
	active?: boolean
	className?: string
}

const STEM = 'var(--theme-secondary)'
const LEAF = 'var(--theme-primary)'

/**
 * A small SVG plant whose growth follows the seed's stage: a seed in a mound,
 * a sprout with two leaves, a taller stem with a bud, then a flower.
 * Decorative; the stage is always written out next to it.
 */
export function Plant({ stage, active = false, className = 'h-20 w-20' }: PlantProps) {
	return (
		<svg viewBox="0 0 80 80" className={className} aria-hidden="true" focusable="false" data-stage={stage} data-active={active}>
			{active && (
				<circle className="garden-plant-glow" cx="40" cy="40" r="30" fill="rgba(var(--theme-primary-rgb), 0.18)" />
			)}

			{/* Soil */}
			<ellipse cx="40" cy="70" rx="26" ry="5" fill="rgb(63 63 70)" />
			<path d="M18 70 Q40 60 62 70 Z" fill="rgb(82 82 91)" />

			<g className={active ? 'garden-plant-sway' : undefined}>
				{stage === 'seed' && (
					<ellipse cx="40" cy="62" rx="5" ry="3.5" fill={LEAF} transform="rotate(-20 40 62)" />
				)}

				{stage === 'growing' && (
					<>
						<path d="M40 68 V48" stroke={STEM} strokeWidth="2.5" strokeLinecap="round" fill="none" />
						<path d="M40 52 C33 50 28 44 29 40 C35 40 40 45 40 52 Z" fill={LEAF} />
						<path d="M40 50 C47 48 52 42 51 38 C45 38 40 43 40 50 Z" fill={LEAF} />
					</>
				)}

				{stage === 'ready' && (
					<>
						<path d="M40 68 V28" stroke={STEM} strokeWidth="2.5" strokeLinecap="round" fill="none" />
						<path d="M40 56 C32 54 27 47 28 43 C35 43 40 49 40 56 Z" fill={LEAF} />
						<path d="M40 46 C48 44 53 37 52 33 C45 33 40 39 40 46 Z" fill={LEAF} />
						<path d="M40 30 C35 26 35 18 40 13 C45 18 45 26 40 30 Z" fill={STEM} />
						<path d="M40 30 C38 25 38 19 40 15" stroke="rgba(var(--theme-primary-rgb), 0.8)" strokeWidth="1.2" fill="none" />
					</>
				)}

				{stage === 'published' && (
					<>
						<path d="M40 68 V30" stroke={STEM} strokeWidth="2.5" strokeLinecap="round" fill="none" />
						<path d="M40 58 C32 56 27 49 28 45 C35 45 40 51 40 58 Z" fill={LEAF} />
						<path d="M40 48 C48 46 53 39 52 35 C45 35 40 41 40 48 Z" fill={LEAF} />
						{[0, 72, 144, 216, 288].map((angle) => (
							<ellipse
								key={angle}
								cx="40"
								cy="15"
								rx="5"
								ry="8"
								fill={LEAF}
								opacity="0.9"
								transform={`rotate(${angle} 40 23)`}
							/>
						))}
						<circle cx="40" cy="23" r="4.5" fill={STEM} />
					</>
				)}
			</g>
		</svg>
	)
}
