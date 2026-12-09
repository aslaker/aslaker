import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ThemeProvider } from '../../context/ThemeContext'
import { CommandPalette, filterCommands } from './CommandPalette'

const navigationItems = [
	{ label: 'Projects', href: '#projects' },
	{ label: 'Contact', href: '#contact' },
]

function Harness({ onNavigate = vi.fn(), onBookCall = vi.fn() }) {
	const [open, setOpen] = useState(false)
	return (
		<ThemeProvider>
			<input aria-label="Elsewhere" />
			<CommandPalette
				open={open}
				onOpenChange={setOpen}
				navigationItems={navigationItems}
				onNavigate={onNavigate}
				onBookCall={onBookCall}
			/>
		</ThemeProvider>
	)
}

const prompt = () => screen.getByRole('combobox', { name: 'Command' })

describe('CommandPalette', () => {
	it('opens with Cmd+K and closes with Escape', () => {
		render(<Harness />)
		expect(screen.queryByRole('dialog')).toBeNull()

		fireEvent.keyDown(window, { key: 'k', metaKey: true })
		expect(screen.getByRole('dialog', { name: 'Command palette' })).toBeInTheDocument()
		expect(prompt()).toHaveFocus()

		fireEvent.keyDown(prompt(), { key: 'Escape' })
		expect(screen.queryByRole('dialog')).toBeNull()
	})

	it('opens with "/" but not while the reader is typing in a field', () => {
		render(<Harness />)
		fireEvent.keyDown(screen.getByRole('textbox', { name: 'Elsewhere' }), { key: '/' })
		expect(screen.queryByRole('dialog')).toBeNull()

		fireEvent.keyDown(document.body, { key: '/' })
		expect(screen.getByRole('dialog')).toBeInTheDocument()
	})

	it('runs a nav command and closes', () => {
		const onNavigate = vi.fn()
		render(<Harness onNavigate={onNavigate} />)
		fireEvent.keyDown(window, { key: 'k', ctrlKey: true })

		fireEvent.change(prompt(), { target: { value: 'gp' } })
		expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([expect.stringContaining('goto projects')])
		fireEvent.keyDown(prompt(), { key: 'Enter' })

		expect(onNavigate).toHaveBeenCalledWith('#projects')
		expect(screen.queryByRole('dialog')).toBeNull()
	})

	it('cycles the theme and logs the result', () => {
		render(<Harness />)
		fireEvent.keyDown(window, { key: 'k', metaKey: true })
		fireEvent.change(prompt(), { target: { value: 'theme next' } })
		fireEvent.keyDown(prompt(), { key: 'Enter' })

		expect(screen.getByRole('log')).toHaveTextContent('theme → cyberpunk')
		expect(document.documentElement.style.getPropertyValue('--theme-primary')).toBe('#f472b6')
	})

	it('reports unknown commands', () => {
		render(<Harness />)
		fireEvent.keyDown(window, { key: 'k', metaKey: true })
		fireEvent.change(prompt(), { target: { value: 'rm -rf' } })
		fireEvent.keyDown(prompt(), { key: 'Enter' })
		expect(screen.getByRole('log')).toHaveTextContent('zsh: command not found: rm -rf')
	})
})

describe('filterCommands', () => {
	const commands = [
		{ id: 'a', label: 'goto projects', run: () => {} },
		{ id: 'b', label: 'theme next', run: () => {} },
		{ id: 'c', label: 'theme ocean', hidden: true, run: () => {} },
		{ id: 'd', label: 'sudo hire adam', hidden: true, run: () => {} },
	]
	const ids = (query: string) => filterCommands(commands, query).map((c) => c.id)

	it('lists only the visible commands for an empty query or help', () => {
		expect(ids('')).toEqual(['a', 'b'])
		expect(ids('help')).toEqual(['a', 'b'])
	})

	it('shows hidden commands only for a prefix of their label', () => {
		expect(ids('theme')).toEqual(['b', 'c'])
		expect(ids('sudo')).toEqual(['d'])
		expect(ids('s')).not.toContain('d')
		expect(ids('su')).toEqual(['d'])
	})
})
