// omp's role hub in the composer: the model/thinking switchers become one Role trigger that opens the Roles view.
// Picking a role writes its model choice to the conversation through the session agent's Configure.
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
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
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComposerButtonProps,
	type ComposerFooterViewProps,
	composerPart,
	type TextSourceProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CATALOG_PATH, MODEL_PATH, RoleApp, STATS_PATH } from "./contract.ts";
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
	const hubRef = useRef<HTMLDivElement | null>(null);
	const searchRef = useRef<HTMLInputElement | null>(null);
	const wasOpen = useRef(false);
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

	// A click outside the dialog closes it; the chip's own click is its trigger.
	useEffect(() => {
		if (!open) return;
		const onDown = (event: MouseEvent) => {
			const target = event.target;
			if (!(target instanceof Node)) return;
			if (hubRef.current?.contains(target) === true) return;
			if (trigger.current?.contains(target) === true) return;
			setOpen(false);
		};
		document.addEventListener("mousedown", onDown);
		return () => document.removeEventListener("mousedown", onDown);
	}, [open]);

	// Focus moves to the search field while the dialog is open, and returns to the chip when it closes.
	useEffect(() => {
		if (open) {
			wasOpen.current = true;
			searchRef.current?.focus();
			return;
		}
		if (wasOpen.current) {
			wasOpen.current = false;
			trigger.current?.focus();
		}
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

	/** Remembers the role this conversation runs at (the one the model and level match), per conversation. */
	const remember = (role: string | undefined) => {
		setPicked(role);
		try {
			if (role === undefined) localStorage.removeItem(key);
			else localStorage.setItem(key, role);
		} catch {
			// The pick still applies; only its memory is lost.
		}
	};

	const pick = (role: Role) => {
		// Only a chat role names a conversation's model: a kind role is used on demand by its tools.
		if (role.kind !== "chat") return;
		const target = choice(role, rows);
		if (target === undefined) return;
		const model = { ...target, thinking: thinkingOf(role.thinkingLevel) };
		remember(role.name);
		action.run((ctx) => configure.setModel({ conversation, model }, ctx));
		recorded.current = `${model.provider}/${model.model}/${model.thinking}`;
		recordUse({ role: role.name, via: "picker", ...place(sessionId, conversationId) });
	};

	const pickModel = (row: Rows[number], model: ModelInfo) => {
		const thinking =
			current !== null && current !== undefined && current.provider === row.provider && current.model === model.model
				? current.thinking
				: thinkingFor(model);
		const modelChoice = {
			provider: row.provider as ModelChoice["provider"],
			model: model.model as ModelChoice["model"],
			thinking,
		};
		// A model change is a role change too: the role routing to the model and level becomes the active one.
		const matched = rolesOfModel(roles, rows, modelChoice);
		const active = picked !== undefined && matched.includes(picked) ? picked : matched[0];
		remember(active);
		action.run((ctx) => configure.setModel({ conversation, model: modelChoice }, ctx));
		recorded.current = `${row.provider}/${model.model}/${thinking}`;
		recordUse(
			active === undefined
				? { model: `${row.provider}/${model.model}`, via: "model", ...place(sessionId, conversationId) }
				: { role: active, via: "picker", ...place(sessionId, conversationId) },
		);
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

	const onHubKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		const root = hubRef.current;
		if (root === null) return;
		if (event.key === "Tab") {
			const focusables = [
				...root.querySelectorAll<HTMLElement>(
					'button:not(:disabled), input, [href], [tabindex]:not([tabindex="-1"])',
				),
			].filter((element) => element.offsetParent !== null);
			const first = focusables[0];
			const last = focusables.at(-1);
			if (first === undefined || last === undefined) return;
			const active = document.activeElement;
			if (event.shiftKey && (active === first || !root.contains(active))) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && (active === last || !root.contains(active))) {
				event.preventDefault();
				first.focus();
			}
			return;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			const listRows = [...root.querySelectorAll<HTMLElement>("[data-row]")];
			if (listRows.length === 0) return;
			const active = document.activeElement;
			const index = active instanceof HTMLElement ? listRows.indexOf(active) : -1;
			const next =
				event.key === "ArrowDown"
					? index < 0
						? 0
						: (index + 1) % listRows.length
					: index <= 0
						? listRows.length - 1
						: index - 1;
			event.preventDefault();
			listRows[next]?.focus();
		}
	};

	const hub = (
		<div className={styles.backdrop}>
			<div
				aria-label="Models"
				aria-modal="true"
				className={styles.hub}
				onKeyDown={onHubKeyDown}
				ref={hubRef}
				role="dialog"
			>
				<header className={styles.head}>
					<span className={styles.title}>Models</span>
					<input
						aria-label={view.kind === "roles" ? "Search roles" : "Search models"}
						className={styles.search}
						onChange={(event) => setSearch(event.currentTarget.value)}
						placeholder={view.kind === "roles" ? "Search roles…" : "Search models…"}
						ref={searchRef}
						type="search"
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
												const active = role.name === selected;
												return (
													<button
														aria-current={active ? "true" : undefined}
														className={`${styles.row} ${role.enabled ? "" : styles.off}`}
														data-active={active}
														data-row=""
														key={role.name}
														onClick={() => {
															setDetail(role.name);
															if (usable) pick(role);
														}}
														title={
															usable
																? `Use the ${role.name} role for this conversation`
																: role.kind === "kind"
																	? `${role.name} is used on demand by its tools, not by a conversation`
																	: undefined
														}
														type="button"
													>
														<span className={styles.name}>
															{active ? (
																<span aria-hidden="true" className={styles.check}>
																	✓
																</span>
															) : null}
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
												const active =
													current !== null &&
													current !== undefined &&
													current.provider === group.row.provider &&
													current.model === model.model;
												return (
													<button
														aria-current={active ? "true" : undefined}
														className={styles.row}
														data-active={active}
														data-row=""
														key={modelId}
														onClick={() => pickModel(group.row, model)}
														onFocus={() => setModelPicked(modelId)}
														onMouseEnter={() => setModelPicked(modelId)}
														type="button"
													>
														<span className={styles.name}>
															{active ? (
																<span aria-hidden="true" className={styles.check}>
																	✓
																</span>
															) : null}
															<span>{model.name}</span>
														</span>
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
							shownRole === undefined ? (
								<div className={styles.muted}>Loading roles…</div>
							) : (
								<>
									<RoleDetail
										active={shownRole.name === selected}
										key={shownRole.name}
										models={rows}
										onSaved={setCatalog}
										role={shownRole}
									/>
									<div className={styles.muted}>Roles</div>
									{roleChips}
								</>
							)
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
									value={
										shownModel.model.reasoning
											? current !== null &&
												current !== undefined &&
												current.provider === shownModel.row.provider &&
												current.model === shownModel.model.model
												? current.thinking
												: thinkingFor(shownModel.model)
											: "off"
									}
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
						<button className={styles.action} onClick={() => setOpen(false)} type="button">
							Close
						</button>
					</div>
				</footer>
			</div>
		</div>
	);

	return (
		<>
			<button
				aria-expanded={open}
				aria-haspopup="dialog"
				className={styles.trigger}
				onClick={() => setOpen(true)}
				ref={trigger}
				type="button"
			>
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

/** The route a role names as a model choice: resolved to the offered provider's id when the model is offered here. */
function choiceOfRole(role: Role, models: Rows | undefined): ModelChoice | null {
	if (role.model === undefined) return null;
	const offered = choice(role, models);
	if (offered !== undefined) return offered;
	const slash = role.model.indexOf("/");
	if (slash <= 0) return null;
	const thinking = role.thinkingLevel === undefined || role.thinkingLevel === "auto" ? "medium" : role.thinkingLevel;
	return {
		provider: role.model.slice(0, slash) as ModelChoice["provider"],
		model: role.model.slice(slash + 1) as ModelChoice["model"],
		thinking: thinking as ModelChoice["thinking"],
	};
}

function choiceKey(choice: ModelChoice | null): string {
	return choice === null ? "" : `${choice.provider}/${choice.model}/${choice.thinking}`;
}

/** A model choice as a role file writes it: the provider's name when it is one of the offered rows, else its id. */
function roleModelText(choice: ModelChoice, models: Rows | undefined): string {
	const row = models?.find((item) => item.provider === choice.provider);
	return `${row?.name ?? choice.provider}/${choice.model}`;
}

/**
 * A role in the hub's detail column: its description and the controls for the model and thinking level it routes
 * to. Saving writes the role file through the plugin's model route and refreshes the catalog.
 */
function RoleDetail({
	role,
	models,
	active,
	onSaved,
}: {
	readonly role: Role;
	readonly models: Rows | undefined;
	readonly active: boolean;
	readonly onSaved: (catalog: Catalog) => void;
}) {
	const [choice, setChoice] = useState<ModelChoice | null>(() => choiceOfRole(role, models));
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | undefined>();
	const [saved, setSaved] = useState(false);
	const initial = choiceOfRole(role, models);
	const dirty = choiceKey(choice) !== choiceKey(initial);
	// The role's route came from the catalog: a save (or another page's edit) replaces the role, so the draft follows it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only the role's name and route reset the draft
	useEffect(() => {
		setChoice(choiceOfRole(role, models));
		setError(undefined);
		setSaved(false);
	}, [role.name, role.model, role.thinkingLevel]);

	const save = async () => {
		setBusy(true);
		setError(undefined);
		setSaved(false);
		try {
			const response = await fetch(MODEL_PATH, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					name: role.name,
					model: choice === null ? null : roleModelText(choice, models),
					thinkingLevel: choice === null ? null : choice.thinking,
				}),
			});
			if (!response.ok) {
				const raw = await response.text().catch(() => "");
				let message = raw.trim() === "" ? `${response.status} ${response.statusText}` : raw;
				try {
					const parsed = JSON.parse(raw) as unknown;
					if (typeof parsed === "object" && parsed !== null) {
						const detail = Reflect.get(parsed, "message") ?? Reflect.get(parsed, "error");
						if (typeof detail === "string") message = detail;
					}
				} catch {
					// Not JSON: keep the text.
				}
				throw new Error(message);
			}
			onSaved((await response.json()) as Catalog);
			setSaved(true);
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : String(reason));
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<div className={styles.detailTitle}>
				{role.name.charAt(0).toUpperCase() + role.name.slice(1)}
				{active ? <span className={styles.activeBadge}>Active — this conversation</span> : null}
			</div>
			<p className={styles.roleDescription}>{role.description}</p>
			<div className={styles.roleMeta}>
				{role.annotation === undefined ? null : <span>{role.annotation}</span>}
				<span>{role.kind === "chat" ? "Chat role" : "Kind role"}</span>
				{role.cycle === undefined ? null : <span>{`cycle ${role.cycle}`}</span>}
			</div>
			<div className={styles.editorLabel}>Model and thinking</div>
			<ModelPicker
				models={models as unknown as readonly ProviderRows[] | undefined}
				onChange={(next) => {
					setChoice(next);
					setSaved(false);
				}}
				onNone={() => {
					setChoice(null);
					setSaved(false);
				}}
				value={choice}
			/>
			<div className={styles.editorRow}>
				<button
					className={`${styles.action} ${styles.primary}`}
					disabled={!dirty || busy}
					onClick={() => void save()}
					type="button"
				>
					{busy ? "Saving…" : saved && !dirty ? "Saved" : "Save"}
				</button>
				{error === undefined ? null : <span className={styles.editorError}>{error}</span>}
				{saved && !dirty ? null : (
					<span className={styles.editorNote}>Used when this role is picked or spawned.</span>
				)}
			</div>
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
