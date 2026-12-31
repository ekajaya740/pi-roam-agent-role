// omp's model hub in the composer: the model/thinking switchers become one model chip that opens the Models popover.
// Picking a model writes it to the conversation through the session agent's Configure, and a thinking level writes
// the same model with the new level. The Roles tab is a read-only reference: roles are used on demand by the tools
// (a subagent spawned at a role), never applied to a conversation.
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
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComposerButtonProps,
	type ComposerFooterViewProps,
	composerPart,
	type TextSourceProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type CSSProperties,
	type KeyboardEvent as ReactKeyboardEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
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

/** Records one use for the Role stats page's statistics; best effort and never awaited. */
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

type HubView = "models" | "roles";

/** The thinking levels offered for a reasoning model when its metadata names none. */
const DEFAULT_THINKING: readonly ModelChoice["thinking"][] = ["off", "low", "medium", "high"];

/**
 * The footer without the built-in model and thinking pickers: the model chip beside it is the switcher. It keeps the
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

/** The model metadata a role routes to, for its expanded facts. */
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

function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The composer's model chip: its popover picks the conversation's model and thinking and shows the roles read-only. */
export function RolePicker({ where }: ComposerButtonProps) {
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
	const [open, setOpen] = useState(false);
	const [view, setView] = useState<HubView>("models");
	const [search, setSearch] = useState("");
	const [expanded, setExpanded] = useState<string | undefined>();
	const [anchor, setAnchor] = useState<{ readonly left: number; readonly bottom: number }>({ left: 8, bottom: 8 });
	const trigger = useRef<HTMLButtonElement | null>(null);
	const hubRef = useRef<HTMLDivElement | null>(null);
	const searchRef = useRef<HTMLInputElement | null>(null);
	const wasOpen = useRef(false);
	// The model this composer last recorded a use for: a change to another one is a use made outside the hub too.
	const recorded = useRef<string>("");

	useEffect(() => {
		if (!open) return;
		const close = (event: KeyboardEvent) => {
			if (event.key === "Escape") setOpen(false);
		};
		window.addEventListener("keydown", close);
		return () => window.removeEventListener("keydown", close);
	}, [open]);

	// The popover sits above the model chip, its left edge at the chip's, kept on screen; a phone shows a sheet instead.
	useEffect(() => {
		if (!open) return;
		const measure = () => {
			const rect = trigger.current?.getBoundingClientRect();
			if (rect === undefined) return;
			setAnchor({
				left: Math.max(8, Math.min(rect.left, window.innerWidth - 428)),
				bottom: window.innerHeight - rect.top + 8,
			});
		};
		measure();
		window.addEventListener("resize", measure);
		return () => window.removeEventListener("resize", measure);
	}, [open]);

	// Focus moves into the popover's search field while it is open, and returns to the chip when it closes.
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

	// A click outside the popover (or on the clear backdrop) closes it. The chip is the trigger's own click.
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

	useEffect(() => {
		let live = true;
		void (async () => {
			try {
				const response = await fetch(CATALOG_PATH, { cache: "no-store" });
				if (!response.ok) return;
				const next = (await response.json()) as Catalog;
				if (live) setCatalog(next);
			} catch {
				// The model chip stays; the next open retries.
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
			setSearch("");
			setExpanded(undefined);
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
					setSearch("");
					setExpanded(undefined);
					setOpen(true);
				}
			: undefined,
	);
	// Role stats…: the command menu's way to the Role stats page (the role catalog and the usage statistics).
	useCommand(RolesCommand, () => navigate(homePath([], RoleApp)));

	if (session === undefined || conversation === undefined || configure === undefined) return null;

	const openHub = () => {
		setSearch("");
		setExpanded(undefined);
		setOpen(true);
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

	const setThinking = (level: ModelChoice["thinking"]) => {
		if (current === null || current === undefined) return;
		action.run((ctx) =>
			configure.setModel(
				{ conversation, model: { provider: current.provider, model: current.model, thinking: level } },
				ctx,
			),
		);
	};

	const show = (next: HubView) => {
		setView(next);
		setSearch("");
		setExpanded(undefined);
	};

	const currentModel =
		current === null || current === undefined
			? undefined
			: rows?.find((row) => row.provider === current.provider)?.models.find((item) => item.model === current.model);
	const thinkingLevels: readonly ModelChoice["thinking"][] =
		currentModel?.reasoning === true
			? currentModel.thinkingLevels !== undefined && currentModel.thinkingLevels.length > 0
				? currentModel.thinkingLevels
				: DEFAULT_THINKING
			: [];
	const searchText = search.trim().toLowerCase();

	const allRows = rows ?? [];
	const modelMatches = (row: Rows[number], model: ModelInfo) =>
		searchText === "" ||
		`${model.name} ${model.model} ${row.name} ${row.providerName ?? ""}`.toLowerCase().includes(searchText);
	const modelKey = (row: Rows[number], model: ModelInfo) => `${row.provider}/${model.model}`;
	const currentKey = current === null || current === undefined ? "" : `${current.provider}/${current.model}`;
	// The current provider first, its current model first among its models: a long list starts with what is in use.
	const orderedRows = [...allRows].sort((left, right) => {
		const leftCurrent = current !== null && current !== undefined && left.provider === current.provider ? 0 : 1;
		const rightCurrent = current !== null && current !== undefined && right.provider === current.provider ? 0 : 1;
		return leftCurrent - rightCurrent;
	});
	const modelGroups = orderedRows
		.map((row) => {
			const models = row.models.filter((model) => modelMatches(row, model));
			return {
				row,
				models: [...models].sort((left, right) => {
					const leftKey = modelKey(row, left);
					const rightKey = modelKey(row, right);
					return (leftKey === currentKey ? 0 : 1) - (rightKey === currentKey ? 0 : 1);
				}),
			};
		})
		.filter((group) => group.models.length > 0);

	const roleMatches = (role: Role, text: string) =>
		text === "" ||
		`${role.name} ${role.description} ${role.annotation ?? ""} ${role.kind}`.toLowerCase().includes(text);
	const chatRoles = all.filter((role) => role.kind === "chat");
	const kindRoles = all.filter((role) => role.kind === "kind");
	const roleGroups = [
		{ label: `Chat roles ${chatRoles.length}`, roles: chatRoles.filter((role) => roleMatches(role, searchText)) },
		{ label: `Kind roles ${kindRoles.length}`, roles: kindRoles.filter((role) => roleMatches(role, searchText)) },
	];
	const noModelMatches = modelGroups.length === 0;
	const noRoleMatches = roleGroups.every((group) => group.roles.length === 0);

	const rolesForModel = (row: Rows[number], model: ModelInfo): readonly string[] =>
		roles
			.filter((role) => {
				const target = choice(role, rows);
				return target !== undefined && target.provider === row.provider && target.model === model.model;
			})
			.map((role) => role.name);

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
				aria-label="Models and roles"
				aria-modal="true"
				className={styles.hub}
				onKeyDown={onHubKeyDown}
				ref={hubRef}
				role="dialog"
				style={{ "--hub-left": `${anchor.left}px`, "--hub-bottom": `${anchor.bottom}px` } as CSSProperties}
			>
				<header className={styles.head}>
					<div aria-label="Models and roles" className={styles.views} role="tablist">
						<button
							aria-selected={view === "models"}
							className={styles.viewTab}
							data-active={view === "models"}
							onClick={() => show("models")}
							role="tab"
							type="button"
						>
							Models
						</button>
						<button
							aria-selected={view === "roles"}
							className={styles.viewTab}
							data-active={view === "roles"}
							onClick={() => show("roles")}
							role="tab"
							type="button"
						>
							Roles
						</button>
					</div>
					<button aria-label="Close" className={styles.close} onClick={() => setOpen(false)} type="button">
						×
					</button>
				</header>
				<input
					aria-label={view === "models" ? "Find a model" : "Find a role"}
					className={styles.search}
					onChange={(event) => setSearch(event.currentTarget.value)}
					placeholder={view === "models" ? "Find a model…" : "Find a role…"}
					ref={searchRef}
					type="search"
					value={search}
				/>
				{view === "models" && thinkingLevels.length > 0 && current !== null && current !== undefined ? (
					<div className={styles.thinkingRow}>
						<span className={styles.fieldLabel}>Thinking</span>
						<fieldset aria-label="Thinking level" className={styles.segments}>
							{thinkingLevels.map((level) => (
								<button
									aria-pressed={current.thinking === level}
									className={styles.segment}
									data-active={current.thinking === level}
									key={level}
									onClick={() => setThinking(level)}
									type="button"
								>
									{level}
								</button>
							))}
						</fieldset>
					</div>
				) : null}
				{view === "models" ? (
					<div className={styles.list} data-view="models">
						{rows === undefined ? <p className={styles.empty}>Loading models…</p> : null}
						{rows !== undefined && noModelMatches ? (
							<p className={styles.empty}>{searchText === "" ? "No models offered." : "No models match."}</p>
						) : null}
						{modelGroups.map((group) => (
							<section className={styles.group} key={group.row.provider}>
								<div className={styles.groupHead}>
									<span>{group.row.name}</span>
									<span className={styles.groupCount}>{group.models.length}</span>
								</div>
								{group.models.map((model) => {
									const key = modelKey(group.row, model);
									const isCurrent = key === currentKey;
									const modelRoles = rolesForModel(group.row, model);
									return (
										<button
											aria-current={isCurrent ? "true" : undefined}
											className={styles.row}
											data-current={isCurrent}
											data-row=""
											key={key}
											onClick={() => pickModel(group.row, model)}
											type="button"
										>
											<span className={styles.rowMain}>
												<span className={styles.rowName}>
													<span>{model.name}</span>
													{isCurrent ? (
														<span aria-hidden="true" className={styles.check}>
															✓
														</span>
													) : null}
												</span>
												<span className={styles.rowId}>{model.model}</span>
												{modelRoles.length > 0 ? (
													<span
														className={styles.rowRoles}
														title={modelRoles.length > 3 ? `roles: ${modelRoles.join(", ")}` : undefined}
													>
														{modelRoles.length > 3
															? `roles: ${modelRoles.slice(0, 3).join(" · ")} +${modelRoles.length - 3}`
															: `roles: ${modelRoles.join(" · ")}`}
													</span>
												) : null}
											</span>
											<span className={styles.rowMeta}>{model.contextWindow.toLocaleString()}</span>
										</button>
									);
								})}
							</section>
						))}
					</div>
				) : (
					<div className={styles.list} data-view="roles">
						{all.length === 0 ? <p className={styles.empty}>Loading roles…</p> : null}
						{all.length > 0 && noRoleMatches ? <p className={styles.empty}>No roles match.</p> : null}
						{roleGroups.map((group) => (
							<section className={styles.group} key={group.label}>
								<div className={styles.groupHead}>
									<span>{group.label}</span>
									<span className={styles.groupCount}>{group.roles.length}</span>
								</div>
								{group.roles.map((role) => {
									const isOpen = expanded === role.name;
									const info = modelInfo(role, rows);
									return (
										<div className={styles.roleItem} key={role.name}>
											<button
												aria-expanded={isOpen}
												className={styles.row}
												data-disabled={!role.enabled}
												data-open={isOpen}
												data-row=""
												onClick={() => setExpanded(isOpen ? undefined : role.name)}
												type="button"
											>
												<span className={styles.rowMain}>
													<span className={styles.rowName}>
														<span>{capitalize(role.name)}</span>
														{role.annotation === undefined ? null : (
															<span className={styles.annotation}>{role.annotation}</span>
														)}
														{role.cycle === undefined ? null : (
															<span className={styles.chip}>{`cycle ${role.cycle}`}</span>
														)}
													</span>
													<span className={styles.rowId}>{route(role)}</span>
												</span>
												<span className={styles.rowMeta}>
													{role.thinkingLevel ?? "—"}
													<span aria-hidden="true" className={styles.caret} data-open={isOpen}>
														▾
													</span>
												</span>
											</button>
											{isOpen ? (
												<div className={styles.roleFacts}>
													<p className={styles.roleDesc}>{role.description}</p>
													<Fact
														label="Context"
														value={info === undefined ? "—" : info.contextWindow.toLocaleString()}
													/>
													<Fact
														label="Price"
														value={
															info === undefined ? "—" : `$${info.cost.input}/$${info.cost.output} per M`
														}
													/>
													<Fact
														label="Reasoning"
														value={info === undefined ? "—" : info.reasoning ? "yes" : "no"}
													/>
													<Fact label="Thinking" value={role.thinkingLevel ?? "auto"} />
												</div>
											) : null}
										</div>
									);
								})}
							</section>
						))}
					</div>
				)}
				<footer className={styles.foot}>
					<span className={styles.footHint}>
						{view === "models"
							? "Changes this conversation's model and thinking."
							: "Used on demand — a role is not applied to this conversation."}
					</span>
					<button
						className={styles.linkButton}
						onClick={() => {
							setOpen(false);
							navigate(homePath([], RoleApp));
						}}
						type="button"
					>
						Role stats…
					</button>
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
				onClick={openHub}
				ref={trigger}
				type="button"
			>
				{currentModel?.name ?? current?.model ?? "Choose model"}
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
			<span className={styles.factLabel}>{label}</span>
			<span className={styles.factValue}>{value}</span>
		</div>
	);
}
