import { describe, expect, it } from 'vitest'
import { blogNavItem, navigationItems, withBlogNav } from './site-data'

describe('withBlogNav', () => {
	it('leaves the nav alone when no post is published', () => {
		expect(withBlogNav(navigationItems, false)).toEqual(navigationItems)
	})

	it('adds Blog right before Contact once a post is published', () => {
		const items = withBlogNav(navigationItems, true)
		const blogIndex = items.indexOf(blogNavItem)
		expect(blogIndex).toBeGreaterThan(-1)
		expect(items[blogIndex + 1].href).toBe('#contact')
		expect(items).toHaveLength(navigationItems.length + 1)
	})

	it('never adds Blog twice', () => {
		const once = withBlogNav(navigationItems, true)
		expect(withBlogNav(once, true)).toEqual(once)
	})
})
