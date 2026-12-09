import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { CalendarConfig, TopicOption } from "../../../types";
import { contactEmail } from "../../../data/site-data";
import { useInView } from "../../../hooks/useInView";

interface ContactSectionProps {
	topicOptions: TopicOption[];
	calendarConfig: CalendarConfig;
	onContactClick?: () => void;
}

/** Copies the contact email, then swaps its label to confirm for a moment. */
function CopyEmailButton({ email }: { email: string }) {
	const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

	useEffect(() => {
		if (status === "idle") return;
		const timer = setTimeout(() => setStatus("idle"), 1800);
		return () => clearTimeout(timer);
	}, [status]);

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(email);
			setStatus("copied");
		} catch {
			setStatus("failed");
		}
	};

	return (
		<>
			<button
				type="button"
				onClick={copy}
				className={`btn-press hover:theme-text inline-flex items-center gap-2 font-mono text-sm ${
					status === "copied" ? "text-emerald-400" : "text-zinc-400"
				}`}
			>
				{status === "copied" ? (
					<Check
						aria-hidden="true"
						className="h-4 w-4"
						style={{ animation: "fx-pop 0.45s var(--ease-spring) both" }}
					/>
				) : (
					<Copy aria-hidden="true" className="h-4 w-4" />
				)}
				<span>
					{status === "copied" ? "Copied" : status === "failed" ? "Copy blocked" : "Copy email"}
				</span>
			</button>
			<span role="status" className="sr-only">
				{status === "copied" ? `Copied ${email}` : status === "failed" ? `Couldn't copy. The address is ${email}` : ""}
			</span>
		</>
	);
}

export function ContactSection({ onContactClick }: ContactSectionProps) {
	const [headerRef, headerInView] = useInView<HTMLDivElement>();
	const [cardRef, cardInView] = useInView<HTMLDivElement>();

	return (
		<section
			id="contact"
			className="min-h-screen bg-zinc-950 px-4 py-24 sm:px-6 lg:px-8"
		>
			<div className="pointer-events-none fixed inset-0 overflow-hidden opacity-[0.02]">
				<div
					className="absolute inset-0"
					style={{
						backgroundImage: `
              linear-gradient(rgba(var(--theme-primary-rgb), 0.3) 1px, transparent 1px),
              linear-gradient(90deg, rgba(var(--theme-primary-rgb), 0.3) 1px, transparent 1px)
            `,
						backgroundSize: "60px 60px",
					}}
				/>
			</div>

			<div className="relative mx-auto max-w-2xl">
				<div ref={headerRef} className="reveal reveal-down mb-8" data-shown={headerInView}>
					<div
						className="inline-block rounded bg-zinc-900/80 px-4 py-2"
						style={{
							borderWidth: "1px",
							borderStyle: "solid",
							borderColor: "rgba(var(--theme-primary-dark-rgb), 0.3)",
						}}
					>
						<span
							className="font-mono text-sm"
							style={{ color: "var(--theme-primary-dark)" }}
						>
							<span style={{ color: "var(--theme-primary-darker)" }}>
								adam@portfolio
							</span>
							<span className="text-zinc-500">:</span>
							<span style={{ color: "var(--theme-secondary)" }}>~/contact</span>
							<span className="text-zinc-500">$ </span>
							<span className="text-zinc-300">./reach-out.sh</span>
							<span
								className="ml-1 inline-block h-4 w-2 animate-pulse"
								style={{ backgroundColor: "var(--theme-primary)" }}
							/>
						</span>
					</div>
				</div>

				<div className="reveal reveal-down delay-150" data-shown={headerInView}>
					<h1 className="mb-4 text-3xl font-medium text-zinc-100 sm:text-4xl">
						<span style={{ color: "var(--theme-primary-dark)" }}># </span>
						Let&apos;s Build Something
					</h1>
					<p className="mb-8 max-w-lg text-lg leading-relaxed text-zinc-300">
						Whether you&apos;re looking to integrate AI into your product, need
						a technical partner, or want to explore what&apos;s
						possible—I&apos;d love to hear from you.
					</p>
				</div>

				<div ref={cardRef} className="reveal reveal-blur" data-shown={cardInView}>
					<div className="hover:theme-border-faint group relative overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/50 p-8 transition-[border-color,box-shadow] duration-300 hover:shadow-[0_0_40px_rgba(var(--theme-primary-rgb),0.05)]">
						<div className="absolute right-0 top-0 h-20 w-20 overflow-hidden">
							<div
								className="absolute -right-10 -top-10 h-20 w-20 rotate-45"
								style={{
									background:
										"linear-gradient(to bottom, rgba(var(--theme-primary-dark-rgb), 0.2), transparent)",
								}}
							/>
						</div>

						<div
							className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-5"
							style={{
								background:
									"linear-gradient(to bottom right, rgba(var(--theme-primary-rgb), 0.1), rgba(var(--theme-secondary-rgb), 0.1))",
							}}
						/>

						<div className="relative">
							<div className="mb-6 flex items-center gap-3">
								<div
									className="flex h-10 w-10 items-center justify-center rounded border border-zinc-700/50 bg-zinc-800/50 transition-all duration-300"
									style={{ color: "var(--theme-primary-dark)" }}
								>
									<svg
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										strokeWidth="1.5"
										className="h-5 w-5"
									>
										<path
											d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"
											strokeLinecap="round"
											strokeLinejoin="round"
										/>
									</svg>
								</div>
								<div>
									<h2 className="font-mono text-lg font-medium text-zinc-100">
										Start a Conversation
									</h2>
									<p className="text-sm text-zinc-400">
										Response within 24 hours
									</p>
								</div>
							</div>

							<p className="mb-6 text-zinc-300">
								Tell me a little about what you&apos;re working on, then pick a
								time for a 30-minute call.
							</p>

							<button
								type="button"
								onClick={onContactClick}
								className="btn-press group/btn hover:theme-glow relative inline-flex items-center gap-2 overflow-hidden rounded border-none bg-[var(--theme-primary-dark)] px-8 py-4 font-mono text-sm font-medium uppercase tracking-widest text-zinc-900 hover:bg-[var(--theme-primary)]"
							>
								<div className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-700 group-hover/btn:translate-x-full" />
								<span className="relative flex items-center gap-2">
									<span style={{ color: "var(--theme-primary-darker)" }} aria-hidden="true">
										&gt;
									</span>
									Book a Call
								</span>
							</button>
						</div>

						<div
							className="absolute bottom-0 left-0 h-px w-0 transition-all duration-500 group-hover:w-full"
							style={{
								background: `linear-gradient(to right, var(--theme-primary), var(--theme-secondary))`,
							}}
						/>
					</div>
				</div>

				<div className="reveal mt-8 text-center delay-300" data-shown={cardInView}>
					<p className="mb-4 font-mono text-xs text-zinc-400">
						<span style={{ color: "var(--theme-primary-darker)" }} aria-hidden="true">[</span>
						Or reach out directly
						<span style={{ color: "var(--theme-primary-darker)" }} aria-hidden="true">]</span>
					</p>
					<div className="flex flex-wrap justify-center gap-6">
						<a
							href={`mailto:${contactEmail}`}
							className="hover:theme-text group inline-flex items-center gap-2 font-mono text-sm text-zinc-400 transition-colors"
						>
							<svg
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								strokeWidth="1.5"
								className="h-4 w-4"
							>
								<path
									d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
									strokeLinecap="round"
									strokeLinejoin="round"
								/>
							</svg>
							<span>Email</span>
						</a>
						<a
							href="https://linkedin.com/in/adam-slaker"
							target="_blank"
							rel="noopener noreferrer"
							className="hover:theme-text group inline-flex items-center gap-2 font-mono text-sm text-zinc-400 transition-colors"
						>
							<svg
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								strokeWidth="1.5"
								className="h-4 w-4"
							>
								<path d="M16 8a6 6 0 016 6v7h-4v-7a2 2 0 00-2-2 2 2 0 00-2 2v7h-4v-7a6 6 0 016-6z" />
								<rect x="2" y="9" width="4" height="12" />
								<circle cx="4" cy="4" r="2" />
							</svg>
							<span>LinkedIn</span>
						</a>
						<CopyEmailButton email={contactEmail} />
					</div>
				</div>

				<div className="reveal mt-12 text-center delay-500" data-shown={cardInView}>
					<p className="font-mono text-xs text-zinc-600">
						<span style={{ color: "var(--theme-primary-darker)" }}>[</span>
						Currently accepting new projects
						<span style={{ color: "var(--theme-primary-darker)" }}>]</span>
					</p>
				</div>
			</div>
		</section>
	);
}
