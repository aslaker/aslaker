// Shape's card: the title, point and audience, with the agents' latest
// proposals by each field and the front matter a save will write.
import { useState } from "react";

import { FIELDS, type Field } from "../server/types.ts";
import { AGENT_NAMES, latestProposals, type FieldProposal } from "../shared/agents.ts";
import { cleanField, splitFile } from "../shared/front-matter.ts";
import { editedFiles, fieldOf } from "./editing.ts";
import { Chip, Setting } from "./parts.tsx";
import type { Agents } from "./useAgents.ts";
import type { PostEditing } from "./useEditing.ts";

const LABELS: Record<Field, string> = { title: "Title", point: "Point", audience: "Audience" };

function Proposed({ field, proposal, value, onAccept }: { field: Field; proposal: FieldProposal; value: string; onAccept(text: string): void }) {
	const { agent, setting, texts } = proposal;
	return (
		<div className="ws-proposal" role="group" aria-label={`Proposed ${field}`}>
			<div className="ws-reply-head">
				<Chip tone={agent}>{AGENT_NAMES[agent]}</Chip>
				{setting && <Setting setting={setting} />}
			</div>
			<ul>
				{texts.map((text) => {
					const taken = cleanField(value) === text;
					return (
						<li key={text}>
							<span>{text}</span>
							<button type="button" className="ws-button" disabled={taken} aria-label={`${taken ? "Accepted" : "Accept"}: ${text}`} onClick={() => onAccept(text)}>
								{taken ? "Accepted" : "Accept"}
							</button>
						</li>
					);
				})}
			</ul>
		</div>
	);
}

export function ShapeCard({ post, agents }: { post: PostEditing; agents: Agents }) {
	const { editing } = post;
	/** How each field got the text it shows, since this card opened. */
	const [marks, setMarks] = useState<Partial<Record<Field, "updated" | "edited by you">>>({});
	const proposals = latestProposals(agents.thread?.rounds ?? []);
	const files = editedFiles(editing);
	const hasPost = files["post.md"] !== undefined;
	const untitled = hasPost && !cleanField(fieldOf(editing, "title"));
	const set = (field: Field, text: string, mark: "updated" | "edited by you") => {
		post.setField(field, text);
		setMarks((all) => ({ ...all, [field]: mark }));
	};
	return (
		<section className="ws-card" aria-label="Title, point and audience">
			{FIELDS.map((field) => {
				const value = fieldOf(editing, field);
				const proposal = proposals[field];
				return (
					<div key={field} className="ws-card-field">
						<div className="ws-card-label">
							<label htmlFor={`ws-field-${field}`}>{LABELS[field]}</label>
							{marks[field] && <span className="ws-mark">{marks[field]}</span>}
						</div>
						<textarea
							id={`ws-field-${field}`}
							rows={field === "title" ? 1 : 2}
							value={value}
							placeholder={`No ${field} yet`}
							onChange={(e) => set(field, e.target.value, "edited by you")}
						/>
						{proposal && <Proposed field={field} proposal={proposal} value={value} onAccept={(text) => set(field, text, "updated")} />}
					</div>
				);
			})}
			<details>
				<summary>
					Front matter in <span className="ws-mono">{hasPost ? "post.md" : "seed.md"}</span>
				</summary>
				{!hasPost && <p>There's no post.md until the post has a title. What you type is kept in seed.md.</p>}
				{untitled && <p>post.md keeps its title until you give it another one.</p>}
				<pre className="ws-mono">{splitFile(files[hasPost ? "post.md" : "seed.md"] ?? "").front.trim()}</pre>
			</details>
		</section>
	);
}
