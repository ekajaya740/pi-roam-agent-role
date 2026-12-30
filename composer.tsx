// omp's role routing in the composer: a role picker replaces the model/thinking switchers, and picking a role writes
// that role's model choice to the conversation through the session agent's Configure.
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps, ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useState } from "react";
import { CATALOG_PATH } from "./contract.ts";
import styles from "./role-picker.module.css";

type Role = {
	readonly name: string;
	readonly kind: "chat" | "kind";
	readonly model?: string;
	readonly thinkingLevel?: string;
	readonly enabled: boolean;
};

type Catalog = { readonly roles: readonly Role[] };

type Rows = readonly {
	readonly provider: string;
	readonly name: string;
	readonly models: readonly { readonly model: string }[];
}[];

/** The footer without the built-in model and thinking pickers: the roles part beside it is the switcher. */
export function RoleFooter({ location, figures }: ComposerFooterViewProps) {
	return (
		<>
			<div />
			<div>
				{location}
				{figures}
			</div>
		</>
	);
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

/** The composer's role switcher: one routing slot per chat role. */
export function RolePicker({ where }: ComposerButtonProps) {
	const session = where.session;
	const conversation = where.conversation;
	const agent = useSessionAgent(session ?? ("" as never), ["model", "settings"]);
	const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
	const action = useAction(configure);
	const offered = useSessionModels(where.workspace, "own");
	const rows = offered.kind === "ready" ? (offered.rows as Rows) : undefined;
	const [catalog, setCatalog] = useState<Catalog | undefined>();
	const [picked, setPicked] = useState<string | undefined>();
	const key = `pi-roam-role:${session ?? ""}:${conversation ?? ""}`;
	useEffect(() => {
		try {
			setPicked(localStorage.getItem(key) ?? undefined);
		} catch {
			setPicked(undefined);
		}
	}, [key]);

	useEffect(() => {
		let live = true;
		void (async () => {
			try {
				const response = await fetch(CATALOG_PATH, { cache: "no-store" });
				if (!response.ok) return;
				const next = (await response.json()) as Catalog;
				if (live) setCatalog(next);
			} catch {
				// The role picker stays; the next open retries.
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
			target.thinking === current.thinking
		);
	};
	// Several roles share a model and level; remember the one picked so Vision does not snap back to smol.
	const selected = same(roles.find((role) => role.name === picked)) ? (picked ?? "") : roleOf(roles, current, rows);

	if (session === undefined || conversation === undefined || configure === undefined) return null;

	const pick = (name: string) => {
		const role = roles.find((item) => item.name === name);
		if (role === undefined) return;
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
	};

	return (
		<label>
			<select
				aria-label="Role"
				className={styles.select}
				onChange={(event) => pick(event.currentTarget.value)}
				value={selected}
			>
				<option value="">Role</option>
				{roles.map((role) => (
					<option disabled={choice(role, rows) === undefined} key={role.name} value={role.name}>
						{role.name}
					</option>
				))}
			</select>
		</label>
	);
}

/** The replacement footer, contributed by the web facet. */
export function RoleFooterPart() {
	return RoleFooter;
}
