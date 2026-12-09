import { describe, expect, it } from 'vitest'
import { decodeDuration, decodeFrame, easeOutCubic, fuzzyMatch, typedLength } from './motion'

const timing = { start: 150, step: 65 }

describe('decodeFrame', () => {
	it('hides every character before the intro starts, so server and client markup match', () => {
		expect(decodeFrame('Adam', 0, timing).every((c) => c.state === 'hidden')).toBe(true)
	})

	it('locks characters in left to right while later ones scramble', () => {
		const frame = decodeFrame('Adam', 150 + 65, timing)
		expect(frame.map((c) => c.state)).toEqual(['locked', 'locked', 'scrambling', 'scrambling'])
		expect(frame[0].char).toBe('A')
		expect(frame[2].char).not.toBe('a')
	})

	it('shows the real text once the decode has finished', () => {
		const text = 'Adam Slaker'
		const frame = decodeFrame(text, decodeDuration(text, timing), timing)
		expect(frame.map((c) => c.char).join('')).toBe(text)
		expect(frame.every((c) => c.state === 'locked')).toBe(true)
	})

	it('keeps spaces as spaces while scrambling', () => {
		const frame = decodeFrame('A B', 100, timing)
		expect(frame[1]).toEqual({ char: ' ', state: 'scrambling' })
	})
})

describe('typedLength', () => {
	it('types nothing before the start and stops at the full length', () => {
		expect(typedLength(10, 100, 600, 22)).toBe(0)
		expect(typedLength(10, 600 + 22 * 3, 600, 22)).toBe(3)
		expect(typedLength(10, 99999, 600, 22)).toBe(10)
	})
})

describe('easeOutCubic', () => {
	it('runs from 0 to 1 and clamps outside that range', () => {
		expect(easeOutCubic(-1)).toBe(0)
		expect(easeOutCubic(0)).toBe(0)
		expect(easeOutCubic(1)).toBe(1)
		expect(easeOutCubic(2)).toBe(1)
		expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
	})
})

describe('fuzzyMatch', () => {
	it('matches characters in order, ignoring case and gaps', () => {
		expect(fuzzyMatch('goto projects', 'gp')).toBe(true)
		expect(fuzzyMatch('goto projects', 'GOTO')).toBe(true)
		expect(fuzzyMatch('goto projects', 'pg')).toBe(false)
		expect(fuzzyMatch('copy email', '')).toBe(true)
	})
})
