/** Copy for the /about and /consulting pages. Facts only: nothing here is estimated or invented. */

import type { NavigationItem } from "../types";
import { navigationItems } from "./site-data";

/** The home page's section links, made to work from another page. */
export const pageNavigation = (current: string): NavigationItem[] =>
	navigationItems.map((item) => ({
		...item,
		href: item.href.startsWith("#") ? `/${item.href}` : item.href,
		isActive: item.href === current,
	}));

export interface PageLink {
	label: string;
	href: string;
}

export interface PageSection {
	id: string;
	heading: string;
	paragraphs?: string[];
	bullets?: string[];
	links?: PageLink[];
}

export interface ContentPage {
	path: string;
	title: string;
	description: string;
	heading: string;
	intro: string[];
	sections: PageSection[];
}

export const aboutPage: ContentPage = {
	path: "/about",
	title: "About Adam Slaker | Agentic Engineer in Madison, WI",
	description:
		"Adam Slaker is a software engineer of 10+ years in Madison, Wisconsin, co-founder of Tasterra and Aperant, and founder of LocalTech Labs.",
	heading: "About Adam Slaker",
	intro: [
		"I haven't written a line of code by hand since July 2025. I'm shipping more than I ever have.",
		"I've been building software for more than 10 years. These days I'm an agentic engineer and AI consultant based in Madison, Wisconsin. I work mostly remotely, with teams locally and across the country.",
	],
	sections: [
		{
			id: "expertise",
			heading: "What I work on",
			bullets: [
				"Agentic engineering: directing AI coding agents from a spec to shipped software.",
				"Multi-agent systems: several agents working in parallel, each in its own git worktree, checking their work before it lands.",
				"Applied AI in products and operations: retrieval (RAG), workflow automation and AI features people actually use.",
				"Technical leadership: architecture, build or buy calls and helping a team adopt AI tools.",
			],
			links: [{ label: "Read what I've learned on the blog", href: "/blog" }],
		},
		{
			id: "co-founded",
			heading: "Companies I've co-founded",
			bullets: [
				"Aperant: an autonomous AI coding platform. The open source project has more than 14,000 GitHub stars.",
				"Tasterra: sensory analysis software that helps craft beverage producers run taste panels and keep their product consistent.",
			],
			links: [
				{ label: "Aperant", href: "https://aperant.com" },
				{ label: "Aperant on GitHub", href: "https://github.com/AndyMik90/Aperant" },
				{ label: "Tasterra", href: "https://tasterra.app" },
			],
		},
		{
			id: "building",
			heading: "What else I'm building",
			bullets: [
				"LocalTech Labs is my company. It's where my client work happens.",
				"Spanreedr, a LocalTech Labs product, helps solo founders turn their ideas into a consistent newsletter.",
				"Ephemeris is a pet project that tracks the International Space Station, because some things are just fun.",
			],
			links: [
				{ label: "LocalTech Labs", href: "https://localtechlabs.io" },
				{ label: "Ephemeris", href: "https://ephemeris.observer" },
			],
		},
		{
			id: "elsewhere",
			heading: "Find me",
			links: [
				{ label: "GitHub", href: "https://github.com/aslaker" },
				{ label: "LinkedIn", href: "https://linkedin.com/in/adam-slaker" },
				{ label: "Work with me", href: "/consulting" },
			],
		},
	],
};

export const consultingPage: ContentPage = {
	path: "/consulting",
	title: "AI Consultant & Fractional CTO in Madison, WI | Adam Slaker",
	description:
		"AI consulting and fractional CTO help for founders, small engineering teams and enterprise leaders. Based in Madison, Wisconsin, working remotely.",
	heading: "AI consulting and fractional CTO",
	intro: [
		"I help people get from talking about AI to shipping something with it.",
		"I'm based in Madison, Wisconsin, and I'm a remote worker first. Work is billed through LocalTech Labs.",
	],
	sections: [
		{
			id: "who",
			heading: "Who I work with",
			bullets: [
				"Early stage founders who need to make good technical calls before they can hire for them.",
				"Small engineering teams that want AI coding agents to be part of how they ship.",
				"Leaders at larger companies who know AI matters and are struggling to get started.",
			],
		},
		{
			id: "ai-consulting",
			heading: "AI consulting",
			paragraphs: [
				"We find where AI fits in your business, pick something worth doing first and make a practical plan to build it. That might be an agentic workflow, a retrieval system, an AI feature in your product or getting your engineers comfortable with the tools.",
			],
		},
		{
			id: "fractional-cto",
			heading: "Fractional CTO",
			paragraphs: [
				"Part time technical leadership for startups and growing teams. I help with architecture decisions, build or buy tradeoffs, engineering habits and keeping the technical plan tied to the business one.",
			],
		},
		{
			id: "engagements",
			heading: "How an engagement works",
			bullets: [
				"A 30 minute call. You tell me what you're trying to do and what's in the way.",
				"We agree what a week should look like: how much of my time, on what and with whom.",
				"We work that way for as long as it's useful. You decide the length.",
				"We check in as we go and change the weekly shape when the work changes.",
			],
		},
		{
			id: "speaking",
			heading: "Speaking",
			paragraphs: [
				"I'm available for meetups and tech talks on AI agents, Claude Code workflows, agentic architectures and full stack development in the AI era. Hands on demos and real use cases, not a wall of theory.",
			],
		},
		{
			id: "where",
			heading: "Where I work",
			paragraphs: [
				"Remote across the United States. In person in Madison, Dane County, the Milwaukee area and around the Midwest. I'll travel farther now and then for the right project.",
			],
			links: [
				{ label: "More about me", href: "/about" },
				{ label: "Read the blog", href: "/blog" },
			],
		},
	],
};
