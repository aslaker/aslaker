import { describe, expect, it } from 'vitest'
import { redirectToPrimary } from './redirect'

const location = (url: string) => redirectToPrimary(new Request(url))?.headers.get('location') ?? null

describe('redirectToPrimary', () => {
	it.each(['www.adamslaker.dev', 'adamslaker.com', 'www.adamslaker.com'])('redirects %s, keeping path and query', (host) => {
		expect(location(`https://${host}/blog/a?x=1`)).toBe('https://adamslaker.dev/blog/a?x=1')
	})

	it('redirects plain HTTP on the primary domain', () => {
		expect(location('http://adamslaker.dev/')).toBe('https://adamslaker.dev/')
	})

	it.each(['https://adamslaker.dev/', 'http://localhost:4321/', 'https://preview.example.workers.dev/'])('leaves %s alone', (url) => {
		expect(redirectToPrimary(new Request(url))).toBeNull()
	})
})
