// @ts-check

import cloudflare from '@astrojs/cloudflare';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { d1, r2 } from '@emdash-cms/cloudflare';
import { defineConfig } from 'astro/config';
import emdash from 'emdash/astro';

// https://astro.build/config
//
// The home page is prerendered (`export const prerender = true` in
// src/pages/index.astro). The blog, RSS feed and EmDash admin run on the
// Worker and read posts from D1 at request time.
export default defineConfig({
	site: 'https://adamslaker.dev',
	output: 'server',
	adapter: cloudflare(),
	integrations: [
		react(),
		mdx(),
		// Prerendered pages only; EmDash's /sitemap.xml lists the posts. URLs
		// have no trailing slash, matching the canonical tags.
		sitemap({
			filter: (page) => !page.includes('/_emdash'),
			serialize: (item) => ({ ...item, url: item.url.replace(/(?<=\.dev\/.+)\/$/, '') }),
		}),
		emdash({
			// Binding names must match wrangler.jsonc.
			// session + coalesce match EmDash's Cloudflare templates: reads a
			// request issues together share one D1 round trip. Don't add the
			// global_fetch_strictly_public compatibility flag with sessions on;
			// it stops D1 session queries from completing.
			database: d1({ binding: 'DB', session: 'auto', coalesce: true }),
			storage: r2({ binding: 'MEDIA' }),
		}),
	],
	vite: {
		css: {
			postcss: './postcss.config.mjs',
		},
	},
});
