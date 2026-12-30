// omp's role hub in the composer: the model/thinking switchers become one Role trigger that opens the Roles view.
// Picking a role writes its model choice to the conversation through the session agent's Configure.
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Command,
	homePath,
	navigate,
	SmartToyIcon,
	useAction,
	useCommand,
	useHeld,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComposerButtonProps,
	type ComposerFooterViewProps,
	composerPart,
	type TextSourceProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CATALOG_PATH, RoleApp, STATS_PATH } from "./contract.ts";
import { messages } from "./messages.ts";
import { isModelCommand, MODEL_COMMAND, MODEL_INSERT } from "./model-command.ts";
import { rolePlugin } from "./plugin.ts";
import styles from "./role-picker.module.css";

/** Model…: opens the Models hub, as omp's `/model` does; the command menu finds it by `/model` and "change role". */
export const ModelCommand: Command = {
	id: rolePlugin.id("model"),
	title: messages.message("modelCommand"),
	searchTerms: [messages.message("modelSearch"), messages.message("roleSearch")],
	icon: SmartToyIcon,
	keys: ["alt+m"],
};

/** Role stats…: opens the Role stats page (the catalog, its toggles and the usage statistics); found by "stats",
 * "statistics", "usage" and "roles". */
export const RolesCommand: Command = {
	id: rolePlugin.id("roles"),
	title: messages.message("app"),
	searchTerms: [
		messages.message("statistics"),
		messages.message("usage"),
		messages.message("roles"),
		messages.message("app"),
	],
	icon: SmartToyIcon,
};

/** A hold reading no member: only what the reader may do. */
const NO_READ = [] as const;

/**
 * Contributes `/model` to the composer's `/` list: a pick inserts `/model ` as plain text, and Enter on that draft
 * opens the Models hub (RolePicker's listener) instead of sending the words to the agent.
 */
export function modelCompletion(self: FacetSelf): void {
	composerPart(self, {
		slot: "suggestions",
		part: rolePlugin.id("model-command"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("commandsTitle"), source: ModelSource },
	});
}

/** `/model` when the query matches it and the reader may change the composer's model; else nothing. */
function ModelSource({ query, where, report }: TextSourceProps) {
	const { t } = useMessages(messages);
	const { session, conversation } = where;
	const params = session === undefined || conversation === undefined ? undefined : { session, conversation };
	const hold = useHeld(AgentConversation, params, NO_READ);
	const known = params === undefined || hold.kind !== "loading";
	const opens = hold.kind === "ready" && hold.held.can.configure !== undefined;
	const hint = t("modelHint");
	useEffect(() => {
		const score = rankLabel(query, MODEL_COMMAND);
		const items =
			opens && score > 0 ? [{ key: MODEL_COMMAND, label: MODEL_COMMAND, hint, score, insert: MODEL_INSERT }] : [];
		report({ query, items, done: known });
	}, [query, report, opens, known, hint]);
	return null;
}

/** Where a use happened: the session and its conversation, when the composer knows them. */
function place(
	session: string | undefined,
	conversation: string | undefined,
): { readonly session?: string; readonly conversation?: string } {
	return {
		...(session === undefined ? {} : { session }),
		...(conversation === undefined ? {} : { conversation }),
	};
}

/** Records one use for the Roles page's statistics; best effort and never awaited. */
function recordUse(use: {
	readonly role?: string;
	readonly model?: string;
	readonly via: string;
	readonly session?: string;
	readonly conversation?: string;
}): void {
	void fetch(STATS_PATH, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(use),
	}).then(
		(response) => {
			if (!response.ok) console.error(`pi-roam-agent-role: recording a use failed: ${response.status}`);
		},
		(error: unknown) => {
			console.error("pi-roam-agent-role: recording a use failed", error);
		},
	);
}

/** The roles whose model and thinking level are `model`'s: what a model in effect routes to. */
function rolesOfModel(roles: readonly Role[], rows: Rows | undefined, model: ModelChoice | null | undefined): string[] {
	if (model === null || model === undefined) return [];
	const matched: string[] = [];
	for (const role of roles) {
		const target = choice(role, rows);
		if (
			target !== undefined &&
			target.provider === model.provider &&
			target.model === model.model &&
			target.thinking === model.thinking
		)
			matched.push(role.name);
	}
	return matched;
}

type Role = {
	readonly name: string;
	readonly kind: "chat" | "kind";
	readonly description: string;
	readonly annotation?: string;
	readonly auto?: boolean;
	readonly cycle?: number;
	readonly model?: string;
	readonly thinkingLevel?: string;
	readonly enabled: boolean;
};

type Catalog = { readonly roles: readonly Role[] };

type ModelInfo = {
	readonly model: string;
	readonly name: string;
	readonly reasoning: boolean;
	readonly contextWindow: number;
	readonly cost: { readonly input: number; readonly output: number };
	readonly thinkingLevels?: readonly ModelChoice["thinking"][];
};

type Rows = readonly {
	readonly provider: string;
	readonly name: string;
	readonly providerName?: string;
	readonly models: readonly ModelInfo[];
}[];

type ModelItem = { readonly row: Rows[number]; readonly model: ModelInfo };

type View =
	| { readonly kind: "roles" }
	| { readonly kind: "all" }
	| { readonly kind: "provider"; readonly provider: string };

type Tab = "all" | "chat" | "kind";

/**
 * The footer without the built-in model and thinking pickers: the roles part beside it is the switcher. It keeps the
 * built-in row's own layout (its `.details` flex row, the location and figures at its end, wrapping as a whole), which a
 * plain wrapper of its own would lose (the location icon and figures would stack).
 */
export function RoleFooter(props: ComposerFooterViewProps) {
	return <props.BuiltIn {...props} pickers={null} />;
}

/** The role's model choice among the models this session offers. */
function choice(role: Role, rows: Rows | undefined): ModelChoice | undefined {
	if (role.model === undefined || rows === undefined) return undefined;
	const slash = role.model.indexOf("/");
	if (slash <= 0) return undefined;
	const provider = role.model.slice(0, slash);
	const model = role.model.slice(slash + 1);
	const row = rows.find((item) => item.provider === provider || item.name === provider);
	if (row === undefined || !row.models.some((item) => item.model === model)) return undefined;
	return {
		provider: row.provider as ModelChoice["provider"],
		model: model as ModelChoice["model"],
		thinking: thinkingOf(role.thinkingLevel),
	};
}

/** Pi has no auto level: a role's auto (or no level) runs at medium. */
function thinkingOf(level: string | undefined): ModelChoice["thinking"] {
	if (level === undefined || level === "auto") return "medium";
	return level as ModelChoice["thinking"];
}

/** A direct model pick keeps the current level on the same model; otherwise a reasoning model thinks at medium. */
function thinkingFor(model: ModelInfo): ModelChoice["thinking"] {
	if (!model.reasoning) return "off";
	const levels = model.thinkingLevels ?? [];
	if (levels.includes("medium")) return "medium";
	return levels.find((level) => level !== "off") ?? "medium";
}

/** The role a choice routes to, by model and thinking level. */
function roleOf(roles: readonly Role[], model: ModelChoice | null | undefined, rows: Rows | undefined): string {
	if (model === null || model === undefined) return "";
	for (const role of roles) {
		const target = choice(role, rows);
		if (
			target !== undefined &&
			target.provider === model.provider &&
			target.model === model.model &&
			target.thinking === model.thinking
		)
			return role.name;
	}
	return "";
}

/** The model metadata a role routes to, for the detail column. */
function modelInfo(role: Role | undefined, rows: Rows | undefined): ModelInfo | undefined {
	if (role?.model === undefined || rows === undefined) return undefined;
	const slash = role.model.indexOf("/");
	if (slash <= 0) return undefined;
	const provider = role.model.slice(0, slash);
	const model = role.model.slice(slash + 1);
	return rows
		.find((row) => row.provider === provider || row.name === provider)
		?.models.find((item) => item.model === model);
}

function route(role: Role): string {
	return `${role.auto === true ? "auto → " : ""}${role.model ?? "auto"}`;
}

/** The composer's role switcher: omp's Roles view in a modal. */
export function RolePicker({ where }: ComposerButtonProps) {
	const narrow = useNarrowViewport();
	const session = where.session;
	const conversation = where.conversation;
	const sessionId = session === undefined ? undefined : String(session);
	const conversationId = conversation === undefined ? undefined : String(conversation);
	const agent = useSessionAgent(session ?? ("" as never), ["model", "settings"]);
	const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
	const action = useAction(configure);
	const offered = useSessionModels(where.workspace, "own");
	const rows = offered.kind === "ready" ? (offered.rows as Rows) : undefined;
	const canPick = session !== undefined && conversation !== undefined && configure !== undefined;
	const canPickRef = useRef(canPick);
	canPickRef.current = canPick;
	const [catalog, setCatalog] = useState<Catalog | undefined>();
	const [picked, setPicked] = useState<string | undefined>();
	const [open, setOpen] = useState(false);
	const [tab, setTab] = useState<Tab>("all");
	const [search, setSearch] = useState("");
	const [detail, setDetail] = useState<string | undefined>();
	const [view, setView] = useState<View>({ kind: "roles" });
	const [modelPicked, setModelPicked] = useState<string | undefined>();
	const trigger = useRef<HTMLButtonElement | null>(null);
	// The model this composer last recorded a use for: a change to another one is a use made outside the hub too.
	const recorded = useRef<string>("");
	const key = `pi-roam-role:${session ?? ""}:${conversation ?? ""}`;
	useEffect(() => {
		try {
			setPicked(localStorage.getItem(key) ?? undefined);
		} catch {
			setPicked(undefined);
		}
	}, [key]);

	useEffect(() => {
		if (!open) return;
		const close = (event: KeyboardEvent) => {
			if (event.key === "Escape") setOpen(false);
		};
		window.addEventListener("keydown", close);
		return () => window.removeEventListener("keydown", close);
	}, [open]);

	useEffect(() => {
		let live = true;
		void (async () => {
			try {
				const response = await fetch(CATALOG_PATH, { cache: "no-store" });
				if (!response.ok) return;
				const next = (await response.json()) as Catalog;
				if (live) setCatalog(next);
			} catch {
				// The role trigger stays; the next open retries.
			}
		})();
		return () => {
			live = false;
		};
	}, []);

	const roles = useMemo(
		() => (catalog?.roles ?? []).filter((role) => role.enabled && role.kind === "chat"),
		[catalog],
	);
	const all = catalog?.roles ?? [];
	const settings =
		agent.kind === "ready"
			? (
					agent.held.data.settings as unknown as {
						readonly rows: readonly { readonly conversation: unknown; readonly model?: ModelChoice | null }[];
					}
				).rows
			: undefined;
	const current =
		agent.kind === "ready"
			? (settings?.find((setting) => setting.conversation === conversation)?.model ?? agent.held.data.model)
			: undefined;
	const signature =
		current === undefined || current === null ? "" : `${current.provider}/${current.model}/${current.thinking}`;
	const currentModelKey = current === undefined || current === null ? "" : `${current.provider}/${current.model}`;
	const matchedKey = rolesOfModel(roles, rows, current).join(",");
	useEffect(() => {
		if (!canPickRef.current || signature === "") return;
		const before = recorded.current;
		recorded.current = signature;
		// The first model seen is where the conversation already was, not a use; a later change is one, whichever way it
		// was made (the hub, `/model`, Change model…, another device).
		if (before === "" || before === signature) return;
		const [role] = matchedKey === "" ? [] : matchedKey.split(",");
		recordUse({
			...(role !== undefined ? { role } : { model: currentModelKey }),
			via: "session",
			...place(sessionId, conversationId),
		});
	}, [signature, matchedKey, currentModelKey, sessionId, conversationId]);
	const same = (role: Role | undefined): boolean => {
		if (role === undefined) return false;
		const target = choice(role, rows);
		return (
			target !== undefined &&
			current !== null &&
			current !== undefined &&
			target.provider === current.provider &&
			target.model === current.model &&
			target.thinking === current.thinking
		);
	};
	// Several roles share a model and level; remember the one picked so Vision does not snap back to smol.
	const selected = same(roles.find((role) => role.name === picked)) ? (picked ?? "") : roleOf(roles, current, rows);
	const shownRole = all.find((role) => role.name === (detail ?? selected)) ?? all[0];

	// `/model` in the composer: Enter on a draft of exactly that opens this hub instead of sending it to the agent, and
	// the draft is cleared. The composer's own key handling listens below this panel, so a capture listener runs first.
	useEffect(() => {
		const panel = trigger.current?.closest<HTMLElement>("[data-composer]");
		if (!canPick || panel === null || panel === undefined) return;
		const field = () => panel.querySelector<HTMLElement>("[data-message]");
		// Clears the draft the way a person's delete does: the editor turns its input events into the new value.
		const take = (draft: HTMLElement) => {
			draft.focus();
			const range = document.createRange();
			range.selectNodeContents(draft);
			const selection = window.getSelection();
			selection?.removeAllRanges();
			selection?.addRange(range);
			document.execCommand("delete");
			setOpen(true);
		};
		// Enter sends on a keyboard; on a touch screen Enter adds a line and only the Send button sends, so both are caught.
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
			const draft = field();
			if (draft === null || !isModelCommand(draft.textContent ?? "")) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			take(draft);
		};
		const onClick = (event: MouseEvent) => {
			const send = event.target instanceof Element ? event.target.closest("[data-composer-send]") : null;
			if (send === null) return;
			const draft = field();
			if (draft === null || !isModelCommand(draft.textContent ?? "")) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			take(draft);
		};
		panel.addEventListener("keydown", onKeyDown, true);
		panel.addEventListener("click", onClick, true);
		return () => {
			panel.removeEventListener("keydown", onKeyDown, true);
			panel.removeEventListener("click", onClick, true);
		};
	}, [canPick]);

	// Model…: the command menu's way to open this hub, where the composer may change the model.
	useCommand(
		ModelCommand,
		canPick
			? () => {
					setOpen(true);
				}
			: undefined,
	);
	// Role stats…: the command menu's way to the Role stats page (the role catalog and the usage statistics).
	useCommand(RolesCommand, () => navigate(homePath([], RoleApp)));

	if (session === undefined || conversation === undefined || configure === undefined) return null;

	const pick = (role: Role) => {
		// Only a chat role names a conversation's model: a kind role is used on demand by its tools.
		if (role.kind !== "chat") return;
		const target = choice(role, rows);
		if (target === undefined) return;
		const model = { ...target, thinking: thinkingOf(role.thinkingLevel) };
		setPicked(role.name);
		try {
			localStorage.setItem(key, role.name);
		} catch {
			// The pick still applies; only its memory is lost.
		}
		action.run((ctx) => configure.setModel({ conversation, model }, ctx));
		recorded.current = `${model.provider}/${model.model}/${model.thinking}`;
		recordUse({ role: role.name, via: "picker", ...place(sessionId, conversationId) });
		setOpen(false);
	};

	const pickModel = (row: Rows[number], model: ModelInfo) => {
		const thinking =
			current !== null && current !== undefined && current.provider === row.provider && current.model === model.model
				? current.thinking
				: thinkingFor(model);
		action.run((ctx) =>
			configure.setModel(
				{
					conversation,
					model: {
						provider: row.provider as ModelChoice["provider"],
						model: model.model as ModelChoice["model"],
						thinking,
					},
				},
				ctx,
			),
		);
		recorded.current = `${row.provider}/${model.model}/${thinking}`;
		recordUse({ model: `${row.provider}/${model.model}`, via: "model", ...place(sessionId, conversationId) });
		setOpen(false);
	};

	const show = (next: View) => {
		setView(next);
		setSearch("");
		setModelPicked(undefined);
	};
	const selectRole = (name: string) => {
		setView({ kind: "roles" });
		setSearch("");
		setDetail(name);
	};

	const chat = all.filter((role) => role.kind === "chat");
	const kinds = all.filter((role) => role.kind === "kind");
	const matches = (role: Role) =>
		search.trim() === "" ||
		`${role.name} ${role.description} ${role.annotation ?? ""}`.toLowerCase().includes(search.toLowerCase());
	const groups =
		tab === "chat"
			? [{ label: `Chat roles ${chat.length}`, roles: chat.filter(matches) }]
			: tab === "kind"
				? [{ label: `Kind roles ${kinds.length}`, roles: kinds.filter(matches) }]
				: [
						{ label: `Chat roles ${chat.length}`, roles: chat.filter(matches) },
						{ label: `Kind roles ${kinds.length}`, roles: kinds.filter(matches) },
					];
	const info = modelInfo(shownRole, rows);
	const currentModel =
		current === null || current === undefined
			? undefined
			: rows?.find((row) => row.provider === current.provider)?.models.find((item) => item.model === current.model);
	const counts = { all: all.length, chat: chat.length, kind: kinds.length };

	const allRows = rows ?? [];
	const modelTotal = allRows.reduce((sum, row) => sum + row.models.length, 0);
	const providerRows = view.kind === "provider" ? allRows.filter((row) => row.provider === view.provider) : allRows;
	const searchText = search.trim().toLowerCase();
	const modelMatches = (row: Rows[number], model: ModelInfo) =>
		searchText === "" ||
		`${model.name} ${model.model} ${row.name} ${row.providerName ?? ""}`.toLowerCase().includes(searchText);
	const modelKey = (row: Rows[number], model: ModelInfo) => `${row.provider}/${model.model}`;
	const modelGroups =
		view.kind === "roles"
			? []
			: providerRows
					.map((row) => ({ row, models: row.models.filter((model) => modelMatches(row, model)) }))
					.filter((group) => group.models.length > 0);
	const modelItems: readonly ModelItem[] = modelGroups.flatMap((group) =>
		group.models.map((model) => ({ row: group.row, model })),
	);
	const shownModel = modelItems.find((item) => modelKey(item.row, item.model) === modelPicked) ?? modelItems[0];
	const shownModelKey = shownModel === undefined ? "" : modelKey(shownModel.row, shownModel.model);
	const modelRoles =
		shownModel === undefined
			? []
			: all.filter((role) => {
					const target = choice(role, rows);
					return (
						target !== undefined &&
						target.provider === shownModel.row.provider &&
						target.model === shownModel.model.model
					);
				});
	const total =
		view.kind === "roles"
			? counts.all
			: view.kind === "provider"
				? (allRows.find((row) => row.provider === view.provider)?.models.length ?? 0)
				: modelTotal;

	const tabButton = (id: Tab, label: string) => (
		<button className={styles.tab} data-active={tab === id} key={id} onClick={() => setTab(id)} type="button">
			{label} {counts[id]}
		</button>
	);

	const roleChips = (
		<div className={styles.roleChips}>
			{all.map((role) => (
				<button
					className={styles.roleChip}
					data-active={
						view.kind === "roles"
							? role.name === shownRole?.name
							: modelRoles.some((item) => item.name === role.name)
					}
					key={role.name}
					onClick={() => selectRole(role.name)}
					type="button"
				>
					{role.name}
				</button>
			))}
		</div>
	);

	const hub = (
		<div className={styles.backdrop}>
			<div className={styles.hub}>
				<header className={styles.head}>
					<span className={styles.title}>Models</span>
					<span className={styles.hint}>Cleared roles fall back to auto-selection</span>
					<input
						className={styles.search}
						onChange={(event) => setSearch(event.currentTarget.value)}
						placeholder="Search models…"
						value={search}
					/>
					<span className={styles.count}>{total}</span>
					<button aria-label="Close" className={styles.headClose} onClick={() => setOpen(false)} type="button">
						×
					</button>
				</header>
				<div className={styles.body}>
					<nav className={styles.nav}>
						<button
							className={styles.navItem}
							data-active={view.kind === "roles"}
							onClick={() => show({ kind: "roles" })}
							type="button"
						>
							<span>Roles</span>
							<span>{counts.all}</span>
						</button>
						<button
							className={styles.navItem}
							data-active={view.kind === "all"}
							onClick={() => show({ kind: "all" })}
							type="button"
						>
							<span>All models</span>
							<span>{modelTotal}</span>
						</button>
						<div className={styles.navHead}>Providers</div>
						{allRows.map((row) => (
							<button
								className={styles.navItem}
								data-active={view.kind === "provider" && view.provider === row.provider}
								key={row.provider}
								onClick={() => show({ kind: "provider", provider: row.provider })}
								type="button"
							>
								<span>{row.name}</span>
								<span>{row.models.length}</span>
							</button>
						))}
					</nav>
					<div className={styles.main}>
						{view.kind === "roles" ? (
							<>
								<div className={styles.tabs}>
									{tabButton("all", "All")}
									{tabButton("chat", "Chat")}
									{tabButton("kind", "Kinds")}
								</div>
								<div className={styles.rows}>
									{groups.map((group) => (
										<div key={group.label}>
											<div className={styles.groupHead}>
												<span>{group.label}</span>
												<span>Model</span>
												<span>Thinking</span>
											</div>
											{group.roles.map((role) => {
												const usable =
													role.enabled && role.kind === "chat" && choice(role, rows) !== undefined;
												const active = narrow ? role.name === selected : role.name === shownRole?.name;
												return (
													<button
														className={`${styles.row} ${role.enabled ? "" : styles.off}`}
														data-active={active}
														key={role.name}
														onClick={() => {
															// A phone picks at a tap: there is no room for a detail pane and a second press.
															if (!narrow) setDetail(role.name);
															else if (usable) pick(role);
														}}
														type="button"
													>
														<span className={styles.name}>
															{narrow && active ? <span className={styles.check}>✓</span> : null}
															<span>{role.name.charAt(0).toUpperCase() + role.name.slice(1)}</span>
															{role.cycle === undefined ? null : (
																<span className={styles.chip}>cycle {role.cycle}</span>
															)}
															{role.annotation === undefined ? null : (
																<span className={styles.annotation}>{role.annotation}</span>
															)}
														</span>
														<span className={styles.model}>{route(role)}</span>
														<span className={styles.thinking}>{role.thinkingLevel ?? "—"}</span>
														<span className={styles.desc}>{role.description}</span>
													</button>
												);
											})}
										</div>
									))}
								</div>
							</>
						) : (
							<>
								<div className={styles.tabs}>
									<span className={`${styles.tab} ${styles.tabStatic}`} data-active="true">
										{view.kind === "provider"
											? (allRows.find((row) => row.provider === view.provider)?.name ?? "Provider")
											: "All models"}{" "}
										{modelItems.length}
									</span>
								</div>
								<div className={styles.rows}>
									{modelGroups.length === 0 ? (
										<div className={styles.groupHead}>
											<span>No models</span>
										</div>
									) : null}
									{modelGroups.map((group) => (
										<div key={group.row.provider}>
											<div className={styles.groupHead}>
												<span>{`${group.row.name} ${group.models.length}`}</span>
												<span>Model</span>
												<span>Context</span>
											</div>
											{group.models.map((model) => {
												const modelId = modelKey(group.row, model);
												const active = narrow
													? current !== null &&
														current !== undefined &&
														current.provider === group.row.provider &&
														current.model === model.model
													: modelId === shownModelKey;
												return (
													<button
														className={styles.row}
														data-active={active}
														key={modelId}
														onClick={() => {
															if (!narrow) setModelPicked(modelId);
															else pickModel(group.row, model);
														}}
														type="button"
													>
														<span className={styles.name}>{model.name}</span>
														<span className={styles.model}>{model.model}</span>
														<span className={styles.thinking}>
															{model.contextWindow.toLocaleString()}
														</span>
													</button>
												);
											})}
										</div>
									))}
								</div>
							</>
						)}
					</div>
					<aside className={styles.detail}>
						{view.kind === "roles" ? (
							<>
								<div className={styles.detailTitle}>{info?.name ?? "Auto-selected model"}</div>
								<div className={styles.detailName}>{shownRole?.model ?? "auto"}</div>
								<Fact
									label="Context"
									value={info === undefined ? "auto" : info.contextWindow.toLocaleString()}
								/>
								<Fact
									label="Price"
									value={info === undefined ? "—" : `$${info.cost.input}/$${info.cost.output} per M`}
								/>
								<Fact label="Reasoning" value={info?.reasoning === true ? "yes" : "no"} />
								<Fact label="Role" value={shownRole?.name ?? "—"} />
								<Fact label="Thinking" value={shownRole?.thinkingLevel ?? "—"} />
								<Fact label="Source" value="configured" />
								<div className={styles.muted}>Roles</div>
								{roleChips}
							</>
						) : shownModel === undefined ? (
							<div className={styles.muted}>No model selected.</div>
						) : (
							<>
								<div className={styles.detailTitle}>{shownModel.model.name}</div>
								<div
									className={styles.detailName}
								>{`${shownModel.row.provider}/${shownModel.model.model}`}</div>
								<Fact label="Context" value={shownModel.model.contextWindow.toLocaleString()} />
								<Fact
									label="Price"
									value={`$${shownModel.model.cost.input}/$${shownModel.model.cost.output} per M`}
								/>
								<Fact label="Reasoning" value={shownModel.model.reasoning ? "yes" : "no"} />
								<Fact label="Provider" value={shownModel.row.name} />
								<Fact
									label="Thinking"
									value={shownModel.model.reasoning ? thinkingFor(shownModel.model) : "off"}
								/>
								<div className={styles.muted}>Roles</div>
								{roleChips}
							</>
						)}
					</aside>
				</div>
				<footer className={styles.foot}>
					<span className={styles.muted}>
						{view.kind === "roles"
							? shownRole === undefined
								? ""
								: shownRole.kind === "kind"
									? `${shownRole.description.replace(/\.$/, "")} · Used on demand by its tools, not by a conversation`
									: shownRole.description
							: shownModel === undefined
								? ""
								: `${shownModel.model.name} · ${shownModel.row.name}`}
					</span>
					<div className={styles.footRight}>
						<button
							className={styles.action}
							onClick={() => {
								setOpen(false);
								navigate(homePath([], RoleApp));
							}}
							type="button"
						>
							Role stats…
						</button>
						<button className={styles.action} onClick={() => setOpen(false)} type="button">
							Close
						</button>
						{view.kind === "roles" ? (
							<button
								className={`${styles.action} ${styles.primary}`}
								disabled={
									shownRole === undefined || shownRole.kind !== "chat" || choice(shownRole, rows) === undefined
								}
								title="Sets this conversation's model and thinking level to this role's"
								onClick={() => {
									if (shownRole !== undefined) pick(shownRole);
								}}
								type="button"
							>
								Use role
							</button>
						) : (
							<button
								className={`${styles.action} ${styles.primary}`}
								disabled={shownModel === undefined}
								onClick={() => {
									if (shownModel !== undefined) pickModel(shownModel.row, shownModel.model);
								}}
								type="button"
							>
								Use model
							</button>
						)}
					</div>
				</footer>
			</div>
		</div>
	);

	return (
		<>
			<button className={styles.trigger} onClick={() => setOpen(true)} ref={trigger} type="button">
				{narrow && selected !== ""
					? selected.charAt(0).toUpperCase() + selected.slice(1)
					: (currentModel?.name ?? current?.model ?? "Choose model")}
				{current?.thinking === undefined ? null : <span className={styles.level}>{current.thinking}</span>}
				<span className={styles.chevron}>▾</span>
			</button>
			{open ? createPortal(hub, document.body) : null}
		</>
	);
}

function Fact({ label, value }: { readonly label: string; readonly value: string }) {
	return (
		<div className={styles.fact}>
			<span>{label}</span>
			<span className={styles.factValue}>{value}</span>
		</div>
	);
}
