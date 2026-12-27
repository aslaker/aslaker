// @ts-check

import cloudflare from '@astrojs/cloudflare';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { d1, r2 } from '@emdash-cms/cloudflare';
import { defineConfig } from 'astro/config';
import emdash from 'emdash/astro';
import { writingStudioPlugin } from '@local/emdash-writing-studio';
import { writingStudioDev } from '@local/emdash-writing-studio/dev';

// The Writing Studio (PROTOTYPE) exists only under `astro dev`, and
// `npm run build` fails if dist/ has studio code. writingStudioDev() checks
// Astro's command itself. See docs/plans/2026-12-15-writing-studio.md.
// EmDash reads its plugin list once and has no hook to add one later, so its plugin checks the CLI arguments.
const isDev = process.argv.includes('dev');

// Local dev runs on port 4321 unless `--port` says otherwise (Orca passes
// one). EmDash builds its redirects and passkeys from `siteUrl`, which wins
// over SITE_URL in .dev.vars, so it always matches the port the server is on.
// strictPort stops Vite from moving to another port when this one is taken.
const portFlag = process.argv.findIndex((a) => a === '--port' || a.startsWith('--port='));
const devPort = Number(
	portFlag === -1
		? 4321
		: process.argv[portFlag].includes('=')
			? process.argv[portFlag].split('=')[1]
			: process.argv[portFlag + 1],
);

// https://astro.build/config
//
// The home page is prerendered (`export const prerender = true` in
// src/pages/index.astro). The blog, RSS feed and EmDash admin run on the
// Worker and read posts from D1 at request time.
export default defineConfig({
	site: 'https://adamslaker.dev',
	output: 'server',
	adapter: cloudflare(),
	server: { port: devPort },
	// Blog posts (posts/<slug>/post.md) render their text as written: no
	// curly quotes or dashes, so the page matches the /blog/<slug>.md copy.
	markdown: { smartypants: false },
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
			plugins: isDev ? [writingStudioPlugin()] : [],
			// Production leaves this unset and reads SITE_URL from wrangler.jsonc.
			siteUrl: isDev ? `http://localhost:${devPort}` : undefined,
		}),
		writingStudioDev(),
	],
	vite: {
		server: { strictPort: true },
		css: {
			postcss: './postcss.config.mjs',
		},
	},
});
