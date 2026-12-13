import { describe, expect, it } from 'vitest'
import { navigationItems } from './site-data'

describe('navigationItems', () => {
	it('links to the blog right before Contact', () => {
		const hrefs = navigationItems.map((item) => item.href)
		expect(hrefs.indexOf('/blog')).toBe(hrefs.indexOf('#contact') - 1)
	})
})
