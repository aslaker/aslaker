// The agent rail: the roster with each agent's setting, the thread, and the
// composer with the send notice.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { AGENT_IDS, type AgentId, type Target } from "../server/types.ts";
import {
	addressees,
	AGENT_NAMES,
	agentsOf,
	canRetry,
	NO_AGENTS,
	sendNotice,
	settingText,
	splitProposals,
	type AgentSetting,
	type Reply,
	type Round,
} from "../shared/agents.ts";
import { splitChangeNote } from "../shared/draft.ts";
import type { Step } from "../shared/post.ts";
import { Chip, Coded, Setting, When } from "./parts.tsx";
import type { Agents } from "./useAgents.ts";

const sha7 = (sha: string) => sha.slice(0, 7);

function Roster({ agents: { thread } }: { agents: Agents }) {
	return (
		<ul className="ws-roster" aria-label="Agent settings">
			{AGENT_IDS.map((id) => {
				const result = thread?.settings[id];
				return (
					<li key={id}>
						<Chip tone={id}>{AGENT_NAMES[id]}</Chip>
						{result && ("setting" in result ? <Setting {...result} /> : <span className="ws-setting ws-setting--bad"><Coded>{result.error.message}</Coded></span>)}
					</li>
				);
			})}
		</ul>
	);
}

export const GateLine = ({ sha }: { sha: string }) => (
	<p className="ws-gate-line">
		Saved your edits first (<span className="ws-mono">{sha7(sha)}</span>)
	</p>
);

/** The text of a reply without the block or note at its end that the page shows elsewhere. */
const shown = (agent: AgentId, step: Step, text: string) =>
	agent === "drafter" ? splitChangeNote(text).post : step === "shape" ? splitProposals(agent, text).reply : text;

function ReplyHead({ agent, setting, children }: { agent: AgentId; setting?: AgentSetting; children?: ReactNode }) {
	return (
		<div className="ws-reply-head">
			<Chip tone={agent}>{AGENT_NAMES[agent]}</Chip>
			{setting && <Setting setting={setting} />}
			{children}
		</div>
	);
}

function Said({ agent, text }: { agent: AgentId; text: string }) {
	if (!text) return null;
	// Long, and on its way to the editor: it scrolls in its own box.
	if (agent !== "drafter") return <p className="ws-reply-text">{text}</p>;
	return (
		<div className="ws-reply-text ws-reply-text--draft" role="group" aria-label="The Drafter's text" tabIndex={0}>
			{text}
		</div>
	);
}

interface FinishedProps {
	reply: Reply;
	round: Round;
	agents: Agents;
	/** The post is still in the step this was asked in. */
	again: boolean;
	/** This is the stopped draft Adam can still keep. */
	keep: boolean;
}

function Finished({ reply, round, agents, again, keep }: FinishedProps) {
	const { agent, outcome, error, version, same, kept } = reply;
	return (
		<>
			{reply.gate && <GateLine sha={reply.gate} />}
			<ReplyHead agent={agent} setting={reply.setting} />
			<Said agent={agent} text={reply.text} />
			{version && (
				<p>
					{kept ? "Kept as" : "Wrote"} v{version.n}: {version.note} (<span className="ws-mono">{sha7(version.sha)}</span>)
				</p>
			)}
			{same && <p>The same text as the post has now, so there's no new version.</p>}
			{outcome === "stopped" && !version && <p>{kept ? "Stopped. The post already has this text." : "Stopped. Nothing was written to the post."}</p>}
			{outcome === "error" && (
				<p className="ws-problem">
					<Coded>{error ?? "Unknown error"}</Coded>
				</p>
			)}
			{keep && (
				<>
					<p>Keeping it replaces the post's whole text with this part.</p>
					<button type="button" className="ws-button" disabled={agents.replying} onClick={() => void agents.keep()}>
						Keep this partial draft
					</button>
				</>
			)}
			{again && canRetry(agent, reply) && <Retry agent={agent} round={round} agents={agents} />}
		</>
	);
}

const Retry = ({ agent, round, agents }: { agent: AgentId; round: Round; agents: Agents }) => (
	<button type="button" className="ws-button" aria-label={`Retry ${AGENT_NAMES[agent]}`} title={agents.thread ? sendNotice([agent], agents.thread.settings) : undefined} disabled={agents.replying} onClick={() => void agents.ask({ retry: { round: round.id, agent } })}>
		Retry
	</button>
);

function RoundItem({ round, step, agents, keepId }: { round: Round; step: Step | null; agents: Agents; keepId: string | null }) {
	const { live } = agents;
	return (
		<li className="ws-round">
			<div className="ws-reply">
				<div className="ws-reply-head">
					<Chip tone="human">You</Chip>
					<span className="ws-to">{round.target === "all" ? "to all" : `to ${AGENT_NAMES[round.target]}`}</span>
					<When at={round.at} />
				</div>
				<p className="ws-reply-text">{round.opening ? "Moved to Shape: propose the title, point and audience." : round.text}</p>
				{round.gate && <GateLine sha={round.gate} />}
			</div>
			{round.asked.map((agent) => {
				const now = live[agent]?.round === round.id ? live[agent] : null;
				const reply = round.replies[agent];
				return (
					<div key={agent} className="ws-reply" role="group" aria-label={`${AGENT_NAMES[agent]}'s reply`}>
						{now ? (
							<>
								<ReplyHead agent={agent} setting={now.setting}>
									<button type="button" className="ws-button" aria-label={`Stop ${AGENT_NAMES[agent]}`} disabled={now.stopping} onClick={() => agents.stop(agent)}>
										Stop
									</button>
								</ReplyHead>
								{now.text ? <Said agent={agent} text={shown(agent, round.step, now.text)} /> : <p>{now.stopping ? "Stopping…" : "Thinking…"}</p>}
							</>
						) : reply ? (
							// Retry asks again in the step the agent was asked in; its role is another one elsewhere.
							<Finished reply={reply} round={round} again={round.step === step} agents={agents} keep={keepId === round.id && agent === "drafter" && step === "draft"} />
						) : (
							<>
								<ReplyHead agent={agent} />
								<p>{agents.replying ? "Replying…" : "No reply: the dev server went away during this turn."}</p>
								{!agents.replying && round.step === step && <Retry agent={agent} round={round} agents={agents} />}
							</>
						)}
					</div>
				);
			})}
		</li>
	);
}

/** The round whose stopped draft can be kept: the Drafter's latest turn, by when it ended. */
function keepableRound(rounds: readonly Round[]): string | null {
	const last = rounds
		.filter((r) => r.replies.drafter)
		.sort((a, b) => a.replies.drafter!.at.localeCompare(b.replies.drafter!.at))
		.at(-1);
	const reply = last?.replies.drafter;
	return reply?.outcome === "stopped" && !reply.kept && reply.text.trim() ? last!.id : null;
}

interface RailProps {
	agents: Agents;
	/** Null on a read-only post. */
	step: Step | null;
	/** Why nothing can be sent on this post. */
	readOnly?: string;
	/** Something is being saved, or a changed file needs an answer first. */
	blocked: boolean;
}

/** Revise's rail: a strip, until Adam opens it over the pane. Agents are asked from the text there. */
function ReviseRail(props: RailProps) {
	const [open, setOpen] = useState(false);
	const id = useId();
	const { thread } = props.agents;
	return (
		<>
			<aside aria-label="Agents, collapsed" className="ws-strip">
				<button type="button" className="ws-button" aria-label="Agents" title={open ? "Close agents" : "Open agents"} aria-expanded={open} onClick={() => setOpen(!open)}>
					<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
						<rect x="1.5" y="2.5" width="13" height="11" rx="2" />
						<path d={open ? "M10 2.5v11M5 6l2 2-2 2" : "M10 2.5v11M7 6 5 8l2 2"} />
					</svg>
				</button>
				{AGENT_IDS.map((agent) => {
					const result = thread?.settings[agent];
					return (
						<span key={agent} className="ws-tip">
							<button type="button" className={`ws-mark-button ws-mark-button--${agent}`} aria-label={AGENT_NAMES[agent]} aria-describedby={`${id}-${agent}`} onClick={() => setOpen(true)}>
								{AGENT_NAMES[agent][0]}
							</button>
							<span role="tooltip" id={`${id}-${agent}`} className="ws-tip-text">
								{AGENT_NAMES[agent]}
								{result && (
									<>
										{" · "}
										{"setting" in result ? <span className="ws-mono">{settingText(result.setting)}</span> : <Coded>{result.error.message}</Coded>}
									</>
								)}
							</span>
						</span>
					);
				})}
			</aside>
			{open && <Rail {...props} />}
		</>
	);
}

export const AgentRail = (props: RailProps) => (props.step === "revise" ? <ReviseRail {...props} /> : <Rail {...props} />);

function Rail({ agents, step, readOnly, blocked }: RailProps) {
	const { thread, replying, error, said } = agents;
	const [message, setMessage] = useState("");
	const [picked, setPicked] = useState<Target>("all");
	const team = agentsOf(step);
	const target: Target = picked === "all" || team.includes(picked) ? picked : "all";
	const reason = readOnly ?? (team.length ? undefined : NO_AGENTS);
	const rounds = thread?.rounds ?? [];
	// Not before the settings are there: the notice has to name who the post goes to (REQ-54).
	const canSend = thread !== null && !reason && !replying && !blocked && message.trim() !== "";

	async function send() {
		if (!canSend) return;
		// Text typed while it was being sent stays.
		if (await agents.ask({ message, target })) setMessage((now) => (now === message ? "" : now));
	}

	const list = useRef<HTMLOListElement>(null);
	const last = rounds.at(-1)?.id;
	useEffect(() => {
		if (list.current) list.current.scrollTop = list.current.scrollHeight;
	}, [last]);

	const keepId = keepableRound(rounds);
	return (
		<aside aria-label="Agents" className={step === "revise" ? "ws-rail ws-rail--over" : "ws-rail"}>
			<h2>Agents</h2>
			<Roster agents={agents} />
			<ol className="ws-thread" aria-label="Thread" ref={list} tabIndex={rounds.length ? 0 : undefined}>
				{rounds.map((round) => (
					<RoundItem key={round.id} round={round} step={step} agents={agents} keepId={keepId} />
				))}
			</ol>
			{/* Only finished replies are said, once each: the streaming text is outside this region (REQ-86). */}
			<div role="log" aria-live="polite" aria-label="Finished replies" className="ws-announce">
				{said.map(({ id, text }) => (
					<p key={id}>{text}</p>
				))}
			</div>
			{error && (
				<p role="alert" className="ws-problem">
					<Coded>{error}</Coded>
				</p>
			)}
			{!reason && step === "shape" && thread && !replying && !rounds.some((r) => r.step === "shape") && (
				<button type="button" className="ws-button" title={sendNotice(team, thread.settings)} disabled={blocked} onClick={() => void agents.ask({ opening: true })}>
					Ask Clio and the Skeptic for proposals
				</button>
			)}
			{step !== "revise" && <div className="ws-agents" role="group" aria-label="Send to">
				{(["all", ...AGENT_IDS] as const).map((id) => {
					const off = reason ?? (id === "all" || team.includes(id) ? undefined : `${AGENT_NAMES[id]} works in Draft`);
					return (
						// The tooltip is on the wrapper too: some browsers show none for a disabled button.
						<span key={id} title={off}>
							<button
								type="button"
								className="ws-button ws-to-button"
								disabled={off !== undefined}
								title={off}
								aria-pressed={!reason && target === id}
								aria-describedby={reason ? "ws-agents-reason" : undefined}
								onClick={() => setPicked(id)}
							>
								{id === "all" ? "All panel" : <><span aria-hidden="true" className={`ws-dot ws-dot--${id}`} />{AGENT_NAMES[id]}</>}
							</button>
						</span>
					);
				})}
			</div>}
			{step === "revise" ? (
				<p>In Revise, select text to ask an agent</p>
			) : reason ? (
				<p id="ws-agents-reason">{reason}</p>
			) : (
				<form
					className="ws-composer"
					onSubmit={(e) => {
						e.preventDefault();
						void send();
					}}
				>
					<textarea
						aria-label="Message"
						aria-describedby="ws-send-notice"
						rows={3}
						placeholder={step === "shape" ? "Tell them what to change" : "Tell the panel what to change"}
						value={message}
						onChange={(e) => setMessage(e.target.value)}
						onKeyDown={(e) => {
							if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
							e.preventDefault();
							void send();
						}}
					/>
					<div>
						<p id="ws-send-notice">{thread && sendNotice(addressees(target, step), thread.settings)}</p>
						<button type="submit" className="ws-button" aria-keyshortcuts="Meta+Enter" disabled={!canSend}>
							Send <span className="ws-mono">⌘↵</span>
						</button>
					</div>
				</form>
			)}
		</aside>
	);
}
