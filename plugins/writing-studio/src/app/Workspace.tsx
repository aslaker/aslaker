import { POST_FILES, readOnlyText, type PostView } from "../shared/post.ts";
import { getPost } from "./api.ts";
import { useLoad } from "./hooks.ts";
import { CopyCommand, FrontMatterError, History, LoadError, ProvenanceLine, TopBar, type BadgeInfo } from "./parts.tsx";

const AGENTS = ["Drafter", "Clio", "Editor", "Skeptic"];

const badgeFor = ({ slug, readOnly }: PostView): BadgeInfo =>
	readOnly ? { state: "read-only", readOnly, slug } : { state: "worktree", branch: `blog/${slug}` };

/** The four agents, all off for now: on a read-only post because of it, on this worktree's until ST-4. */
function AgentRail({ reason }: { reason: string }) {
	return (
		<aside aria-label="Agents" className="ws-rail">
			<h2>Agents</h2>
			<div className="ws-agents">
				{AGENTS.map((name) => (
					// The tooltip is on the wrapper too: some browsers show none for a disabled button.
					<span key={name} title={reason}>
						<button type="button" className="ws-button" disabled title={reason} aria-describedby="ws-agents-reason">
							<span aria-hidden="true" className={`ws-dot ws-dot--${name.toLowerCase()}`} />
							{name}
						</button>
					</span>
				))}
			</div>
			<p id="ws-agents-reason">{reason}</p>
		</aside>
	);
}

/** Where to fix the post's error: the file it names, the file with the bad field, or null for the folder itself. */
function errorFile({ file, frontMatterError }: PostView): string | null {
	const field = frontMatterError?.field ?? "";
	if ((POST_FILES as readonly string[]).includes(field)) return field;
	return field.startsWith("folder") ? null : file;
}

/** True when the editor shows the raw file: any error, unless it's in a file beside the one shown. */
function showsRaw(post: PostView) {
	const at = errorFile(post);
	return post.frontMatterError !== undefined && (at === null || at === post.file);
}

/** The post's text. Never editable yet: there's no save route, so typing would lose text (ST-3 adds both). */
function Editor({ post }: { post: PostView }) {
	const raw = showsRaw(post);
	const text = raw ? (post.file && post.files[post.file]) : post.body.trim();
	// Without a file there's nothing to show; the error above says so.
	if (!post.file || text === undefined || text === null) return null;
	return (
		<textarea
			className={raw ? "ws-editor ws-editor--raw" : "ws-editor"}
			aria-label={raw ? `${post.file}, raw file` : post.file}
			readOnly
			spellCheck={false}
			rows={text.split("\n").length + 1}
			placeholder={`${post.file} has no text yet.`}
			value={text}
		/>
	);
}

function Post({ post }: { post: PostView }) {
	const { readOnly, frontMatterError } = post;
	return (
		<div className="ws-workspace">
			<main className="ws-pane">
				<div className="ws-column">
					<div className="ws-notice">
						{readOnly ? (
							<>
								<p>You can read this post here, but not change it. To write it, start its own worktree:</p>
								<CopyCommand slug={post.slug} />
							</>
						) : (
							<p>This is this worktree's post. Editing arrives with saving (ST-3), so it's read-only for now.</p>
						)}
					</div>
					{frontMatterError && (
						<div role="alert" className="ws-alert">
							<div>
								<FrontMatterError error={frontMatterError} />
								<p>
									Fix it in posts/{post.slug}/{errorFile(post)}.
									{showsRaw(post) && post.file && post.files[post.file] !== undefined && ` This is the raw ${post.file}.`}
								</p>
							</div>
						</div>
					)}
					<h1>{post.title ?? (post.seed ? <em>{post.seed}</em> : "Untitled")}</h1>
					<div className="ws-meta">
						<span>{post.stage ?? "no stage"}</span>
						<ProvenanceLine provenance={post.provenance} />
					</div>
					<Editor post={post} />
				</div>
			</main>
			<AgentRail reason={readOnly ? readOnlyText(readOnly) : "Agents arrive with ST-4"} />
		</div>
	);
}

export function Workspace({ slug }: { slug: string }) {
	const [post, retry] = useLoad(() => getPost(slug));
	if (post.state === "ready") {
		return (
			<>
				<TopBar title={post.data.title ?? slug} step={post.data.step} badge={badgeFor(post.data)}>
					<History slug={slug} />
				</TopBar>
				<Post post={post.data} />
			</>
		);
	}
	return (
		<>
			<TopBar title={slug} badge={post.state === "loading" ? { state: "checking" } : undefined} />
			<main className="ws-list">
				{post.state === "error" ? (
					<LoadError heading={`Couldn't open ${slug}`} message={post.message} retry={retry} />
				) : (
					<div role="status" aria-label="Loading the post">
						{[0, 1, 2, 3, 4, 5].map((n) => (
							<div key={n} className="ws-skeleton" />
						))}
					</div>
				)}
			</main>
		</>
	);
}
