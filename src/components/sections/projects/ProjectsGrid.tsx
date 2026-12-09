import { useEffect, useState } from "react";
import type { Project } from "../../../types";
import { PROJECT_PHASES } from "../../../data/site-data";
import { useInView } from "../../../hooks/useInView";
import { useTypewriter } from "../../../hooks/useTypewriter";
import { PHASE_COLOR_CLASSES, ProjectCard } from "./ProjectCard";
import { ProjectModal } from "./ProjectModal";

interface ProjectsGridProps {
	projects: Project[];
	onSelectProject?: (id: string) => void;
	onGitHubClick?: (url: string) => void;
	onDemoClick?: (url: string) => void;
	onCloseModal?: () => void;
	onContinueToAbout?: () => void;
	githubProfileUrl?: string;
}

const LIST_COMMAND = "ls -la";

/** Project counts per phase, in phase order, for the `ls` summary line. */
function phaseCounts(projects: Project[]) {
	return Object.entries(PROJECT_PHASES)
		.sort(([, a], [, b]) => a.order - b.order)
		.map(([phase, meta]) => ({
			phase,
			meta,
			count: projects.filter((p) => p.phase === phase).length,
		}))
		.filter((entry) => entry.count > 0);
}

export function ProjectsGrid({
	projects,
	onSelectProject,
	onGitHubClick,
	onDemoClick,
	onCloseModal,
	onContinueToAbout,
	githubProfileUrl = "https://github.com/aslaker",
}: ProjectsGridProps) {
	const [selectedProject, setSelectedProject] = useState<Project | null>(null);
	const [headerRef, headerInView] = useInView<HTMLDivElement>();
	const [gridRef, gridInView] = useInView<HTMLDivElement>();
	const [ctaRef, ctaInView] = useInView<HTMLDivElement>();
	const typed = useTypewriter(LIST_COMMAND, headerInView, { speed: 45, delay: 250 });

	// Handle keyboard escape
	useEffect(() => {
		const handleKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape" && selectedProject) {
				handleCloseModal();
			}
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [selectedProject]);

	const handleSelectProject = (project: Project) => {
		setSelectedProject(project);
		onSelectProject?.(project.id);
	};

	const handleCloseModal = () => {
		setSelectedProject(null);
		onCloseModal?.();
	};

	const handleGitHubClick = (url: string) => {
		onGitHubClick?.(url);
		window.open(url, "_blank", "noopener,noreferrer");
	};

	const handleDemoClick = (url: string) => {
		onDemoClick?.(url);
		window.open(url, "_blank", "noopener,noreferrer");
	};

	return (
		<section
			id="projects"
			className="min-h-screen bg-zinc-950 px-4 py-24 sm:px-6 lg:px-8"
		>
			<div className="relative mx-auto max-w-4xl">
				{/* Section heading for accessibility */}
				<h2 className="sr-only">Projects</h2>

				<div ref={headerRef}>
					{/* Terminal header: the command types itself when it scrolls into view */}
					<div className="reveal reveal-down mb-8" data-shown={headerInView}>
						<div className="inline-block rounded bg-zinc-900/80 px-4 py-2" style={{ borderWidth: '1px', borderStyle: 'solid', borderColor: 'rgba(var(--theme-primary-dark-rgb), 0.3)' }}>
							<span className="font-mono text-sm" style={{ color: 'var(--theme-primary-dark)' }}>
								<span style={{ color: 'var(--theme-primary-darker)' }}>adam@portfolio</span>
								<span className="text-zinc-500">:</span>
								<span style={{ color: 'var(--theme-secondary)' }}>~/projects</span>
								<span className="text-zinc-500">$ </span>
								<span className="text-zinc-300">{LIST_COMMAND.slice(0, typed)}</span>
								<span className="ml-1 inline-block h-4 w-2 animate-pulse align-middle" style={{ backgroundColor: 'var(--theme-primary)' }} />
								<span className="type-rest text-zinc-300 opacity-0">{LIST_COMMAND.slice(typed)}</span>
							</span>
						</div>
					</div>

					{/* Section description */}
					<div className="reveal reveal-down mb-8 delay-150" data-shown={headerInView}>
						<p className="font-mono text-sm leading-relaxed text-zinc-400">
							<span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">&gt; </span>
							Featured projects showcasing AI/agentic engineering, full-stack
							development, and open source contributions. Click any project to
							explore further.
						</p>
					</div>

					{/* Project count by phase */}
					<div className="reveal reveal-down mb-6 delay-300" data-shown={headerInView}>
						<span className="font-mono text-xs text-zinc-400">
							total {projects.length}
							{phaseCounts(projects).map(({ phase, meta, count }) => (
								<span key={phase}>
									<span aria-hidden="true"> · </span>
									<span className={PHASE_COLOR_CLASSES[meta.color].text}>
										{count} {meta.label.toLowerCase()}
									</span>
								</span>
							))}
						</span>
					</div>
				</div>

				{/* Projects grid */}
				<div ref={gridRef} className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
					{projects.map((project, index) => (
						<ProjectCard
							key={project.id}
							project={project}
							index={index}
							revealed={gridInView}
							onSelect={() => handleSelectProject(project)}
						/>
					))}
				</div>

				{/* Section CTA */}
				<div ref={ctaRef} className="reveal mt-12 text-center" data-shown={ctaInView}>
					<p className="mb-6 font-mono text-xs text-zinc-400">
						<span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">[</span>
						Click a project to view details
						<span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">]</span>
					</p>

					{/* Primary CTA */}
					<button
						type="button"
						onClick={onContinueToAbout}
						className="btn-press btn-trace group theme-text theme-border-dim hover:theme-tint hover:theme-glow-soft inline-flex items-center gap-2 border px-6 py-3 font-mono text-sm uppercase tracking-widest"
					>
						<span style={{ color: 'var(--theme-secondary)' }} aria-hidden="true">
							&gt;
						</span>
						Learn About Me
						<span aria-hidden="true" className="transition-transform duration-300 ease-[var(--ease-out-soft)] group-hover:translate-y-0.5">
							↓
						</span>
					</button>

					{/* Secondary link */}
					<div className="mt-4">
						<a
							href={githubProfileUrl}
							target="_blank"
							rel="noopener noreferrer"
							className="hover:theme-text font-mono text-xs text-zinc-500 transition-colors"
						>
							<span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">[</span>
							View more on GitHub
							<span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">]</span>
						</a>
					</div>
				</div>
			</div>

			{/* Project detail modal */}
			<ProjectModal
				project={selectedProject}
				onClose={handleCloseModal}
				onGitHubClick={handleGitHubClick}
				onDemoClick={handleDemoClick}
			/>
		</section>
	);
}
