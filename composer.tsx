// omp's role hub in the composer: the model/thinking switchers become one Role trigger that opens the Roles view.
// Inside a session, picking a role writes its model choice to the conversation through the session agent's Configure. On
// the start screen (a composer outside a session, the coding app's "What do you want to do?") there is no conversation to
// route yet: the trigger names the role the sessions made there start at and a pick writes that role's choice into the
// nearest Session defaults, the model the new session's make carries.

import { Modal } from "@earendil-works/elanor-react";
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Command,
	SmartToyIcon,
	useAction,
	useCommand,
	useHeld,
	useMessages,
	useNarrowViewport,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { firstOffered, ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComposerButtonProps,
	type ComposerFooterViewProps,
	composerPart,
	type TextSourceProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type KeyboardEvent as ReactKeyboardEvent, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { CATALOG_PATH, MODEL_PATH } from "./contract.ts";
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

/** Pi's thinking levels, lowest to highest: the order a level clamps in. */
const THINKING_ORDER = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/**
 * The level a model runs at when asked for `level`: that one where the model offers it, else the next higher offered,
 * else the nearest lower offered (pi-ai's `clampThinkingLevel`); `level` as asked when the model's levels are unknown.
 */
function clampThinking(
	level: ModelChoice["thinking"],
	offered: readonly ModelChoice["thinking"][] | undefined,
): ModelChoice["thinking"] {
	if (offered === undefined || offered.length === 0 || offered.includes(level)) return level;
	const asked = THINKING_ORDER.indexOf(level);
	if (asked < 0) return level;
	for (let i = asked; i < THINKING_ORDER.length; i++) {
		const candidate = THINKING_ORDER[i];
		if (candidate !== undefined && offered.includes(candidate)) return candidate;
	}
	for (let i = asked - 1; i >= 0; i--) {
		const candidate = THINKING_ORDER[i];
		if (candidate !== undefined && offered.includes(candidate)) return candidate;
	}
	return offered[0] ?? level;
}

/** The offered model a choice names, when this session offers it. */
function modelOfChoice(choice: ModelChoice, rows: Rows | undefined): ModelInfo | undefined {
	const row = rows?.find((item) => item.provider === choice.provider || item.name === choice.provider);
	return row?.models.find((item) => item.model === choice.model);
}

/** The offered model a role routes to, when this session offers it. */
function offeredForRole(
	role: Role,
	rows: Rows | undefined,
): { readonly row: Rows[number]; readonly model: ModelInfo } | undefined {
	if (role.model === undefined || rows === undefined) return undefined;
	const slash = role.model.indexOf("/");
	if (slash <= 0) return undefined;
	const provider = role.model.slice(0, slash);
	const modelId = role.model.slice(slash + 1);
	const row = rows.find((item) => item.provider === provider || item.name === provider);
	const model = row?.models.find((item) => item.model === modelId);
	return row === undefined || model === undefined ? undefined : { row, model };
}

/** The thinking level a role runs at on its model: its written level clamped to the levels that model offers; `auto` stays. */
function roleThinking(role: Role, rows: Rows | undefined): string {
	const raw = role.thinkingLevel;
	if (raw === undefined || raw === "auto") return "auto";
	const found = offeredForRole(role, rows);
	if (found === undefined) return raw;
	return clampThinking(raw as ModelChoice["thinking"], found.model.thinkingLevels);
}

/** The thinking level a conversation's model choice runs at on its model: clamped to what that model offers. */
function thinkingOfChoice(model: ModelChoice, rows: Rows | undefined): ModelChoice["thinking"] {
	return clampThinking(model.thinking, modelOfChoice(model, rows)?.thinkingLevels);
}

/** The roles whose model and thinking level are `model`'s: what a model in effect routes to. */
function rolesOfModel(roles: readonly Role[], rows: Rows | undefined, model: ModelChoice | null | undefined): string[] {
	if (model === null || model === undefined) return [];
	const thinking = thinkingOfChoice(model, rows);
	const matched: string[] = [];
	for (const role of roles) {
		const target = choice(role, rows);
		if (
			target !== undefined &&
			target.provider === model.provider &&
			target.model === model.model &&
			target.thinking === thinking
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

/** The role's model choice among the models this session offers, its thinking clamped to the levels that model offers. */
function choice(role: Role, rows: Rows | undefined): ModelChoice | undefined {
	const found = offeredForRole(role, rows);
	if (found === undefined) return undefined;
	return {
		provider: found.row.provider as ModelChoice["provider"],
		model: found.model.model as ModelChoice["model"],
		thinking: clampThinking(thinkingOf(role.thinkingLevel), found.model.thinkingLevels),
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
	const thinking = thinkingOfChoice(model, rows);
	for (const role of roles) {
		const target = choice(role, rows);
		if (
			target !== undefined &&
			target.provider === model.provider &&
			target.model === model.model &&
			target.thinking === thinking
		)
			return role.name;
	}
	return "";
}

function route(role: Role): string {
	return `${role.auto === true ? "auto → " : ""}${role.model ?? "auto"}`;
}

/**
 * The composer's role switcher: omp's Roles view in a modal. A session's composer routes that conversation; a composer
 * outside one (the start screen) has no conversation yet, so it routes the sessions made there (see `StartRolePicker`).
 */
export function RolePicker(props: ComposerButtonProps) {
	const { session, conversation } = props.where;
	return session === undefined || conversation === undefined ? (
		<StartRolePicker {...props} />
	) : (
		<SessionRolePicker {...props} />
	);
}

/** The roles the hub lists: the plugin's catalog route, read once a switcher mounts, and what a role's save answers. */
function useRoleCatalog(): [Catalog | undefined, (catalog: Catalog) => void] {
	const [catalog, setCatalog] = useState<Catalog | undefined>();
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
	return [catalog, setCatalog];
}

/** The enabled chat roles of `catalog`: what a conversation or a start screen may route. */
function chatRoles(catalog: Catalog | undefined): readonly Role[] {
	return (catalog?.roles ?? []).filter((role) => role.enabled && role.kind === "chat");
}

/** `/model` in the composer: Enter on a draft of exactly that opens the hub instead of sending it to the agent, and the
 * draft is cleared. The composer's own key handling listens below this panel, so a capture listener runs first. */
function useModelDraft(canPick: boolean, chip: RefObject<HTMLButtonElement | null>, open: () => void): void {
	useEffect(() => {
		const panel = chip.current?.closest<HTMLElement>("[data-composer]");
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
			open();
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
	}, [canPick, chip, open]);
}

/** The chip: what the composer routes at, and the level it runs at; a press opens the hub. */
function RoleChip({
	label,
	level,
	open,
	onOpen,
	chipRef,
	title,
	mark,
}: {
	readonly label: string;
	readonly level: string | undefined;
	readonly open: boolean;
	readonly onOpen: () => void;
	readonly chipRef: RefObject<HTMLButtonElement | null>;
	readonly title: string | undefined;
	/** Set on the start screen's chip: the page hides Pi's own pickers beside it (`role-picker.module.css`). */
	readonly mark: boolean;
}) {
	return (
		<button
			aria-expanded={open}
			aria-haspopup="dialog"
			className={styles.trigger}
			data-role-chip={mark ? "" : undefined}
			onClick={onOpen}
			ref={chipRef}
			title={title}
			type="button"
		>
			{label}
			{level === undefined ? null : <span className={styles.level}>{level}</span>}
			<span className={styles.chevron}>▾</span>
		</button>
	);
}

/**
 * A session composer's role chip: the conversation's model choice, which a pick writes through the session agent's
 * Configure (`AgentConversation`'s), and the role that choice routes to.
 */
function SessionRolePicker({ where }: ComposerButtonProps) {
	const narrow = useNarrowViewport();
	const session = where.session;
	const conversation = where.conversation;
	const agent = useSessionAgent(session ?? ("" as never), ["model", "settings"]);
	const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
	const action = useAction(configure);
	const offered = useSessionModels(where.workspace, "own");
	const rows = offered.kind === "ready" ? (offered.rows as Rows) : undefined;
	const canPick = session !== undefined && conversation !== undefined && configure !== undefined;
	const [catalog, setCatalog] = useRoleCatalog();
	const [picked, setPicked] = useState<string | undefined>();
	const [open, setOpen] = useState(false);
	const chip = useRef<HTMLButtonElement | null>(null);
	const key = `pi-roam-role:${session ?? ""}:${conversation ?? ""}`;
	useEffect(() => {
		try {
			setPicked(localStorage.getItem(key) ?? undefined);
		} catch {
			setPicked(undefined);
		}
	}, [key]);

	useModelDraft(canPick, chip, () => setOpen(true));
	// Model…: the command menu's way to open this hub, where the composer may change the model.
	useCommand(
		ModelCommand,
		canPick
			? () => {
					setOpen(true);
				}
			: undefined,
	);
	if (session === undefined || conversation === undefined || configure === undefined) return null;

	const roles = chatRoles(catalog);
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
	const same = (role: Role | undefined): boolean => {
		if (role === undefined) return false;
		const target = choice(role, rows);
		return (
			target !== undefined &&
			current !== null &&
			current !== undefined &&
			target.provider === current.provider &&
			target.model === current.model &&
			target.thinking === thinkingOfChoice(current, rows)
		);
	};
	// Several roles share a model and level; remember the one picked so Vision does not snap back to smol.
	const selected = same(roles.find((role) => role.name === picked)) ? (picked ?? "") : roleOf(roles, current, rows);
	const currentModel =
		current === null || current === undefined
			? undefined
			: rows?.find((row) => row.provider === current.provider)?.models.find((item) => item.model === current.model);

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
		remember(role.name);
		action.run((ctx) => configure.setModel({ conversation, model: target }, ctx));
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
	};

	return (
		<>
			<RoleChip
				chipRef={chip}
				label={
					narrow && selected !== ""
						? selected.charAt(0).toUpperCase() + selected.slice(1)
						: (currentModel?.name ?? current?.model ?? "Choose model")
				}
				level={current?.thinking}
				mark={false}
				onOpen={() => setOpen(true)}
				open={open}
				title={undefined}
			/>
			<ModelsHub
				active={selected}
				activeLabel="Active — this conversation"
				catalog={catalog}
				current={current}
				forWhom="this conversation"
				onOpenChange={setOpen}
				onPickModel={pickModel}
				onPickRole={pick}
				onSaved={setCatalog}
				open={open}
				rows={rows}
				trigger={chip}
			/>
		</>
	);
}

/**
 * The start screen's role chip: a composer outside a session, where a new session is about to be made there. No
 * conversation exists to route, so the choice in effect is the nearest Session defaults' (what a new session starts
 * at), and a pick writes the role's model and thinking level there — the defaults' write, as "Set current model as
 * default" does. Without the defaults' write (none the reader may edit) it draws nothing and Pi's own pickers stay.
 */
function StartRolePicker({ where }: ComposerButtonProps) {
	const offered = useSessionModels(where.workspace, "new");
	const rows = offered.kind === "ready" ? (offered.rows as Rows) : undefined;
	const nearest = useNearestDefaults(where.workspace);
	const defaults = nearest.kind === "ready" ? nearest.defaults : undefined;
	const thing = nearest.kind === "ready" ? nearest.thing : undefined;
	const hold = useThing(SessionDefaultsKind, where.workspace, thing, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const edit = held?.can.edit;
	const action = useAction(held);
	const [catalog, setCatalog] = useRoleCatalog();
	const [open, setOpen] = useState(false);
	const chip = useRef<HTMLButtonElement | null>(null);
	const setModel = useMemo(
		() =>
			edit === undefined ? undefined : (model: ModelChoice) => action.run((ctx) => edit.setFields({ model }, ctx)),
		[edit, action],
	);

	useModelDraft(setModel !== undefined, chip, () => setOpen(true));
	useCommand(
		ModelCommand,
		setModel === undefined
			? undefined
			: () => {
					setOpen(true);
				},
	);
	if (setModel === undefined) return null;

	const roles = chatRoles(catalog);
	// The choice new sessions here start at, as the coding app's start composer takes it: the nearest defaults' model,
	// else the first model the nearest provider offers.
	const current = defaults?.model ?? firstOffered(rows as unknown as readonly ProviderRows[] | undefined) ?? undefined;
	const selected = roleOf(roles, current, rows);
	const currentModel =
		current === null || current === undefined
			? undefined
			: rows?.find((row) => row.provider === current.provider)?.models.find((item) => item.model === current.model);

	const pick = (role: Role) => {
		// Only a chat role names a session's model: a kind role is used on demand by its tools.
		if (role.kind !== "chat") return;
		const target = choice(role, rows);
		if (target !== undefined) setModel(target);
	};

	const pickModel = (row: Rows[number], model: ModelInfo) => {
		const thinking =
			current !== null && current !== undefined && current.provider === row.provider && current.model === model.model
				? current.thinking
				: thinkingFor(model);
		setModel({
			provider: row.provider as ModelChoice["provider"],
			model: model.model as ModelChoice["model"],
			thinking,
		});
	};

	return (
		<>
			<RoleChip
				chipRef={chip}
				label={
					selected === ""
						? (currentModel?.name ?? current?.model ?? "Choose model")
						: selected.charAt(0).toUpperCase() + selected.slice(1)
				}
				level={current?.thinking}
				mark={true}
				onOpen={() => setOpen(true)}
				open={open}
				title="New sessions here start at this role; the Models hub sets it"
			/>
			<ModelsHub
				active={selected}
				activeLabel="Active — new sessions here"
				catalog={catalog}
				current={current}
				forWhom="new sessions here"
				onOpenChange={setOpen}
				onPickModel={pickModel}
				onPickRole={pick}
				onSaved={setCatalog}
				open={open}
				rows={rows}
				trigger={chip}
			/>
		</>
	);
}

/** What `ModelsHub` draws (see its own head). */
type ModelsHubProps = {
	readonly open: boolean;
	readonly onOpenChange: (open: boolean) => void;
	/** The chip the focus returns to when the hub closes. */
	readonly trigger: RefObject<HTMLButtonElement | null>;
	readonly rows: Rows | undefined;
	readonly catalog: Catalog | undefined;
	readonly onSaved: (catalog: Catalog) => void;
	readonly current: ModelChoice | null | undefined;
	/** The role in effect: checked in the roles list, marked Active in its detail. */
	readonly active: string;
	/** The detail's badge words: what "active" means here (this conversation, or new sessions here). */
	readonly activeLabel: string;
	/** Whom a role press routes, in a row's title: "this conversation" or "new sessions here". */
	readonly forWhom: string;
	readonly onPickRole: (role: Role) => void;
	readonly onPickModel: (row: Rows[number], model: ModelInfo) => void;
};

/**
 * The Models hub: omp's three panes (Roles, All models and each provider), over the models this composer offers and
 * the roles of the plugin's catalog. A press applies at once and leaves the dialog open.
 */
function ModelsHub({
	open,
	onOpenChange,
	trigger,
	rows,
	catalog,
	onSaved,
	current,
	active,
	activeLabel,
	forWhom,
	onPickRole,
	onPickModel,
}: ModelsHubProps) {
	const [tab, setTab] = useState<Tab>("all");
	const [search, setSearch] = useState("");
	const [detail, setDetail] = useState<string | undefined>();
	const [view, setView] = useState<View>({ kind: "roles" });
	const [modelPicked, setModelPicked] = useState<string | undefined>();
	// A phone has no detail column: a role row's tap applies the role and opens its detail as the list's own screen.
	const narrow = useNarrowViewport();
	const [phoneDetail, setPhoneDetail] = useState(false);
	const hubRef = useRef<HTMLDivElement | null>(null);
	const searchRef = useRef<HTMLInputElement | null>(null);
	const wasOpen = useRef(false);

	useEffect(() => {
		if (open) {
			wasOpen.current = true;
			return;
		}
		if (wasOpen.current) {
			wasOpen.current = false;
			setPhoneDetail(false);
			trigger.current?.focus();
		}
	}, [open, trigger]);

	const all = catalog?.roles ?? [];
	const shownRole = all.find((role) => role.name === (detail ?? active)) ?? all[0];

	const show = (next: View) => {
		setView(next);
		setSearch("");
		setModelPicked(undefined);
		setPhoneDetail(false);
	};
	const selectRole = (name: string) => {
		setView({ kind: "roles" });
		setSearch("");
		setDetail(name);
		if (narrow) setPhoneDetail(true);
	};

	const chat = all.filter((role) => role.kind === "chat");
	const kinds = all.filter((role) => role.kind === "kind");
	// Every role's place in the cycle order: the role files' own `cycle` numbers first (default 1, smol 2), then the
	// rest in catalog order (chat roles, then kind roles), numbered on from there — so every role shows a cycle.
	const cycleOf = new Map<string, number>();
	for (const [index, role] of [...all]
		.sort((left, right) => {
			const a = left.cycle ?? Number.POSITIVE_INFINITY;
			const b = right.cycle ?? Number.POSITIVE_INFINITY;
			if (a !== b) return a - b;
			return all.indexOf(left) - all.indexOf(right);
		})

		.entries()) {
		cycleOf.set(role.name, role.cycle ?? index + 1);
	}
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

	// The selected role's detail: the description, the model and thinking editor and the role chips. On a desktop it
	// sits in the hub's detail column; on a phone it is the Roles view's own screen (the detail column is hidden there).
	const roleDetail =
		shownRole === undefined ? (
			<div className={styles.muted}>Loading roles…</div>
		) : (
			<>
				<RoleDetail
					active={shownRole.name === active}
					activeLabel={activeLabel}
					cycle={cycleOf.get(shownRole.name) ?? shownRole.cycle}
					key={shownRole.name}
					models={rows}
					onSaved={onSaved}
					role={shownRole}
				/>
				<div className={styles.muted}>Roles</div>
				{roleChips}
			</>
		);

	const onHubKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		const root = hubRef.current;
		if (root === null) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			const listRows = [...root.querySelectorAll<HTMLElement>("[data-row]")];
			if (listRows.length === 0) return;
			const activeElement = document.activeElement;
			const index = activeElement instanceof HTMLElement ? listRows.indexOf(activeElement) : -1;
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

	return (
		<Modal.Root onOpenChange={onOpenChange} open={open}>
			<Modal.Portal>
				<Modal.Backdrop className={styles.backdrop} />
				<Modal.Viewport className={styles.viewport} style={{ padding: 0 }}>
					<Modal.Popup
						aria-label="Models"
						className={styles.hub}
						initialFocus={searchRef}
						onKeyDown={onHubKeyDown}
						ref={hubRef}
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
							<button
								aria-label="Close"
								className={styles.headClose}
								onClick={() => onOpenChange(false)}
								type="button"
							>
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
								{narrow && phoneDetail && view.kind === "roles" ? (
									<div className={styles.phoneDetail}>
										<button className={styles.back} onClick={() => setPhoneDetail(false)} type="button">
											‹ Roles
										</button>
										{roleDetail}
									</div>
								) : view.kind === "roles" ? (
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
														const isActive = role.name === active;
														return (
															<button
																aria-current={isActive ? "true" : undefined}
																className={`${styles.row} ${role.enabled ? "" : styles.off}`}
																data-active={isActive}
																data-row=""
																key={role.name}
																onClick={() => {
																	setDetail(role.name);
																	if (usable) onPickRole(role);
																	if (narrow) setPhoneDetail(true);
																}}
																title={
																	usable
																		? `Use the ${role.name} role for ${forWhom}`
																		: role.kind === "kind"
																			? `${role.name} is used on demand by its tools, not by a conversation`
																			: undefined
																}
																type="button"
															>
																<span className={styles.name}>
																	{isActive ? (
																		<span aria-hidden="true" className={styles.check}>
																			✓
																		</span>
																	) : null}
																	<span>{role.name.charAt(0).toUpperCase() + role.name.slice(1)}</span>
																	<span className={styles.chip}>
																		{`cycle ${String(cycleOf.get(role.name) ?? role.cycle ?? "—")}`}
																	</span>
																	{role.annotation === undefined ? null : (
																		<span className={styles.annotation}>{role.annotation}</span>
																	)}
																</span>
																<span className={styles.model}>{route(role)}</span>
																<span className={styles.thinking}>{roleThinking(role, rows)}</span>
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
														const isCurrent =
															current !== null &&
															current !== undefined &&
															current.provider === group.row.provider &&
															current.model === model.model;
														return (
															<button
																aria-current={isCurrent ? "true" : undefined}
																className={styles.row}
																data-active={isCurrent}
																data-row=""
																key={modelId}
																onClick={() => onPickModel(group.row, model)}
																onFocus={() => setModelPicked(modelId)}
																onMouseEnter={() => setModelPicked(modelId)}
																type="button"
															>
																<span className={styles.name}>
																	{isCurrent ? (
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
									roleDetail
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
														? clampThinking(current.thinking, shownModel.model.thinkingLevels)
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
								<button className={styles.action} onClick={() => onOpenChange(false)} type="button">
									Close
								</button>
							</div>
						</footer>
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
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
	const row = models?.find((item) => item.provider === choice.provider || item.name === choice.provider);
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
	activeLabel,
	cycle,
	onSaved,
}: {
	readonly role: Role;
	readonly models: Rows | undefined;
	readonly active: boolean;
	/** The badge's words for what "active" means here (this conversation, or new sessions here). */
	readonly activeLabel: string;
	/** The role's place in the cycle order (its own `cycle`, else where it falls after those that have one). */
	readonly cycle: number | undefined;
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
					thinkingLevel:
						choice === null
							? null
							: clampThinking(choice.thinking, modelOfChoice(choice, models)?.thinkingLevels),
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
				{active ? <span className={styles.activeBadge}>{activeLabel}</span> : null}
			</div>
			<p className={styles.roleDescription}>{role.description}</p>
			<div className={styles.roleMeta}>
				{role.annotation === undefined ? null : <span>{role.annotation}</span>}
				<span>{role.kind === "chat" ? "Chat role" : "Kind role"}</span>
				{cycle === undefined ? null : <span>{`cycle ${cycle}`}</span>}
			</div>
			{role.thinkingLevel === undefined ||
			role.thinkingLevel === "auto" ||
			roleThinking(role, models) === role.thinkingLevel ? null : (
				<div className={styles.editorNote}>
					{`Runs at ${roleThinking(role, models)} on this model (role file says ${role.thinkingLevel}).`}
				</div>
			)}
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
