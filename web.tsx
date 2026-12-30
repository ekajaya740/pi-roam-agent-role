// The Role stats app: omp's model hub, one row per routing slot. Reads the resolved catalog from the plugin's route
// and toggles a role's disabled state; its Usage tab shows which roles and sessions used roles. Roles are routing
// slots used on demand (a subagent spawned at a role), never picked for a conversation: the plugin leaves the
// composer's own model and thinking pickers in place.
import { Button, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	appView,
	type Command,
	command,
	homePath,
	navigate,
	pageHold,
	SmartToyIcon,
	useCommand,
	useMessages,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { useEffect, useState } from "react";
import { CATALOG_PATH, RoleApp, STATS_PATH, TOGGLE_PATH } from "./contract.ts";
import { RolesTile } from "./home-tile.tsx";
import { messages } from "./messages.ts";
import { rolePlugin } from "./plugin.ts";
import type { SessionUsage, TotalRoleUsage, UsageSummary } from "./stats.ts";
import { resolveTask } from "./tasks.ts";
import styles from "./web.module.css";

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

type CatalogRole = {
	readonly name: string;
	readonly kind: "chat" | "kind";
	readonly description: string;
	readonly annotation?: string;
	readonly tools?: readonly string[];
	readonly model?: string;
	readonly fallbackModel?: string;
	readonly thinkingLevel?: string;
	readonly path: string;
	readonly source: "user" | "bundled";
	readonly enabled: boolean;
};

type Finding = { readonly file: string; readonly level: "error" | "warning"; readonly message: string };

type Catalog = { readonly roles: readonly CatalogRole[]; readonly findings: readonly Finding[] };

type Tab = "all" | "chat" | "kind" | "usage";

type UsageView = "roles" | "sessions";

async function fetchStats(): Promise<UsageSummary> {
	const response = await fetch(STATS_PATH, { cache: "no-store" });
	if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
	return (await response.json()) as UsageSummary;
}

async function postStats(body: unknown): Promise<UsageSummary> {
	const response = await fetch(STATS_PATH, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
	if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
	return (await response.json()) as UsageSummary;
}

export default defineFacet((_host, self) => {
	appView(self, {
		id: RoleApp,
		title: messages.message("app"),
		icon: AddIcon,
		component: RolesApp,
	});
	self.contribute(Translations, messages.translations);
	// Role stats…: the command menu's way to the page, from any app on the page.
	command(self, RolesCommand);
	pageHold(self, RoleStatsCommandHold);
	// The Role stats page's tile on Home.
	homePart(self, { slot: "tile", part: rolePlugin.id("tile"), component: RolesTile });
});

/** The page hold handling Role stats… (the page's command menu runs it from any app). */
function RoleStatsCommandHold() {
	useCommand(RolesCommand, () => navigate(homePath([], RoleApp)));
	return null;
}

function RolesApp() {
	const { t } = useMessages(messages);
	const [catalog, setCatalog] = useState<Catalog | undefined>();
	const [error, setError] = useState<string | undefined>();
	const [tab, setTab] = useState<Tab>("all");
	const [task, setTask] = useState("");
	const [stats, setStats] = useState<UsageSummary | undefined>();
	const [usageView, setUsageView] = useState<UsageView>("roles");
	const sessionRows = stats?.sessions ?? [];
	const sessionIds = sessionRows.map((row) => row.session).filter((id): id is string => id !== null);
	const names = useTargetNames({ workspaces: sessionIds as unknown as readonly WorkspaceId[] });

	const loadStats = () => {
		void fetchStats().then(setStats, (reason) => setError(String(reason)));
	};
	const clearStats = () => {
		void postStats({ clear: true }).then(setStats, (reason) => setError(String(reason)));
	};

	useEffect(() => {
		let live = true;
		void (async () => {
			try {
				const response = await fetch(CATALOG_PATH, { cache: "no-store" });
				if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
				const next = (await response.json()) as Catalog;
				if (live) {
					setCatalog(next);
					setError(undefined);
				}
			} catch (reason) {
				if (live) setError(String(reason));
			}
		})();
		void fetchStats().then(
			(next) => {
				if (live) setStats(next);
			},
			(reason) => {
				if (live) setError(String(reason));
			},
		);
		return () => {
			live = false;
		};
	}, []);

	const toggle = async (role: CatalogRole) => {
		try {
			const response = await fetch(TOGGLE_PATH, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ name: role.name, disabled: role.enabled }),
			});
			if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
			setCatalog((await response.json()) as Catalog);
			setError(undefined);
		} catch (reason) {
			setError(String(reason));
		}
	};

	if (catalog === undefined) {
		return <Text>{error ?? "Loading roles…"}</Text>;
	}

	const chat = catalog.roles.filter((role) => role.kind === "chat");
	const kinds = catalog.roles.filter((role) => role.kind === "kind");
	const groups =
		tab === "chat"
			? [{ id: "chat" as const, label: t("chat"), roles: chat }]
			: tab === "kind"
				? [{ id: "kind" as const, label: t("kinds"), roles: kinds }]
				: [
						{ id: "chat" as const, label: t("chat"), roles: chat },
						{ id: "kind" as const, label: t("kinds"), roles: kinds },
					];
	const tabButton = (id: Tab, label: string, count: number) => (
		<Button
			key={id}
			data-active={tab === id}
			pending={false}
			onClick={() => {
				setTab(id);
				if (id === "usage") loadStats();
			}}
		>
			{`${label} ${count}`}
		</Button>
	);
	const usesOf = (name: string): number => stats?.roles.find((row) => row.role === name)?.uses ?? 0;
	const usage: readonly TotalRoleUsage[] = (stats?.roles ?? []).filter((row) => row.uses > 0);
	const top = usage[0]?.uses ?? 1;
	const sessionCount = sessionRows.filter((row) => row.session !== null).length;
	const sessionLabel = (row: SessionUsage): string => {
		if (row.session === null) return t("noSession");
		return names.workspaces.get(row.session as WorkspaceId)?.name ?? row.session;
	};
	const resolved = task.trim() === "" ? undefined : resolveTask(catalog.roles, task);

	return (
		<div className={styles.app}>
			<header className={styles.head}>
				<h1 className={styles.title}>{t("app")}</h1>
				<div className={styles.task}>
					<input
						className={styles.taskInput}
						aria-label={t("taskPlaceholder")}
						placeholder={t("taskPlaceholder")}
						value={task}
						onChange={(event) => setTask(event.currentTarget.value)}
					/>
					{resolved?.kind === "role" ? (
						<span className={styles.taskResult} data-task-result={resolved.candidate.role.name}>
							{`${t("taskFor")}: ${resolved.candidate.role.name} — ${resolved.candidate.role.model ?? t("auto")} · ${resolved.candidate.role.thinkingLevel ?? "—"}`}
						</span>
					) : resolved?.kind === "ambiguous" ? (
						<span className={styles.taskResult} data-task-result="ambiguous">
							{`${t("taskAmbiguous")}: ${resolved.candidates.map((candidate) => candidate.role.name).join(", ")}`}
						</span>
					) : resolved?.kind === "none" ? (
						<span className={styles.taskResult} data-task-result="none">
							{t("taskNone")}
						</span>
					) : null}
				</div>
			</header>
			<div className={styles.tabs} data-roles-tabs>
				{tabButton("all", t("all"), catalog.roles.length)}
				{tabButton("chat", t("chat"), chat.length)}
				{tabButton("kind", t("kinds"), kinds.length)}
				{tabButton("usage", t("usage"), stats?.total ?? 0)}
			</div>
			{tab === "usage" ? (
				<div className={styles.usage} data-usage-table>
					<div className={styles.usageSummary}>
						<span>{`${stats?.total ?? 0} ${t("uses").toLowerCase()} · ${usage.length} ${t("roles").toLowerCase()} · ${sessionCount} ${t("sessions").toLowerCase()}`}</span>
						{stats !== undefined && stats.total > 0 ? (
							<Button pending={false} onClick={clearStats}>
								{t("clearUsage")}
							</Button>
						) : null}
					</div>
					<div className={styles.tabs} data-usage-views>
						<Button data-active={usageView === "roles"} pending={false} onClick={() => setUsageView("roles")}>
							{`${t("byRole")} ${usage.length}`}
						</Button>
						<Button
							data-active={usageView === "sessions"}
							pending={false}
							onClick={() => setUsageView("sessions")}
						>
							{`${t("bySession")} ${sessionRows.length}`}
						</Button>
					</div>
					{usageView === "roles" ? (
						<div className={styles.usageList} data-usage-roles>
							{usage.length === 0 ? (
								<p className={styles.empty} data-usage-empty>
									{t("usageEmpty")}
								</p>
							) : null}
							{usage.map((row) => (
								<RoleUsageRow key={row.role} row={row} top={top} sessionsLabel={t("sessions").toLowerCase()} />
							))}
						</div>
					) : (
						<div className={styles.usageList} data-usage-sessions>
							{sessionRows.length === 0 ? (
								<p className={styles.empty} data-session-empty>
									{t("sessionsEmpty")}
								</p>
							) : null}
							{sessionRows.map((row) => (
								<SessionUsageRow
									key={row.session ?? "none"}
									row={row}
									label={sessionLabel(row)}
									unknown={row.session === null}
								/>
							))}
						</div>
					)}
				</div>
			) : (
				groups.map((group) => (
					<section className={styles.group} key={group.id}>
						<div className={styles.groupHead}>
							<span>{`${group.id === "chat" ? "Chat roles" : "Kind roles"} ${group.roles.length}`}</span>
							<span className={styles.modelHead}>{t("model")}</span>
							<span>{t("thinking")}</span>
							<span className={styles.usesHead}>{t("uses")}</span>
						</div>
						{group.roles.length === 0 && <Text data-roles-empty>{t("noRoles")}</Text>}
						{group.roles.map((role) => (
							<div
								className={`${styles.row} ${role.enabled ? "" : styles.off}`}
								data-role={role.name}
								key={role.name}
							>
								<button
									className={styles.name}
									onClick={() => void toggle(role)}
									title={role.description}
									type="button"
								>
									{role.name}
								</button>
								<span className={styles.model}>{role.model ?? t("auto")}</span>
								<span className={styles.thinking}>{role.thinkingLevel ?? "—"}</span>
								<span className={styles.uses}>{usesOf(role.name)}</span>
							</div>
						))}
					</section>
				))
			)}
			{catalog.findings.length > 0 && (
				<section className={styles.findings}>
					<Text>{t("findings")}</Text>
					{catalog.findings.map((finding) => (
						<Text key={`${finding.file}:${finding.message}`}>
							{`${finding.level}: ${finding.file} — ${finding.message}`}
						</Text>
					))}
				</section>
			)}
			{error !== undefined && <Text>{error}</Text>}
		</div>
	);
}

/** One role's uses in the Usage tab: its bar, last use, sessions and how it was used. */
function RoleUsageRow({
	row,
	top,
	sessionsLabel,
}: {
	readonly row: TotalRoleUsage;
	readonly top: number;
	readonly sessionsLabel: string;
}) {
	return (
		<div className={styles.usageRow} data-usage={row.role}>
			<div className={styles.usageTop}>
				<span className={styles.usageName}>{row.role}</span>
				<span className={styles.usageCount}>{row.uses}</span>
			</div>
			<div className={styles.bar}>
				<span className={styles.barFill} style={{ width: `${Math.max(6, Math.round((row.uses / top) * 100))}%` }} />
			</div>
			<div className={styles.usageMeta}>
				<span>{`${row.sessions > 0 ? `${row.sessions} ${sessionsLabel} · ` : ""}${ago(row.lastUsedAt)}`}</span>
				<span className={styles.viaChips}>
					{Object.entries(row.byVia).map(([via, count]) => (
						<span className={styles.chip} key={via}>{`${via} ×${count}`}</span>
					))}
				</span>
			</div>
		</div>
	);
}

/** One session's uses in the Usage tab: its roles, busiest first, each with its uses and how it was used. */
function SessionUsageRow({
	row,
	label,
	unknown,
}: {
	readonly row: SessionUsage;
	readonly label: string;
	readonly unknown: boolean;
}) {
	const top = row.roles[0]?.uses ?? 1;
	return (
		<div className={styles.sessionRow} data-session={row.session ?? "none"}>
			<div className={styles.usageTop}>
				<span className={unknown ? styles.sessionUnknown : styles.sessionName}>{label}</span>
				<span className={styles.usageCount}>{row.total}</span>
			</div>
			<div className={styles.sessionRoles}>
				{row.roles.map((entry) => (
					<div className={styles.sessionRole} data-session-role={entry.role} key={entry.role}>
						<span className={styles.sessionRoleName}>{entry.role}</span>
						<div className={styles.bar}>
							<span
								className={styles.barFill}
								style={{ width: `${Math.max(6, Math.round((entry.uses / top) * 100))}%` }}
							/>
						</div>
						<span className={styles.sessionRoleCount}>{entry.uses}</span>
						<span className={styles.viaChips}>
							{Object.entries(entry.byVia).map(([via, count]) => (
								<span className={styles.chip} key={via}>{`${via} ×${count}`}</span>
							))}
						</span>
					</div>
				))}
			</div>
			<div className={styles.usageMeta}>
				<span>{ago(row.lastUsedAt)}</span>
			</div>
		</div>
	);
}

/** A time as "3 min ago": the last use, in the reader's language. */
function ago(iso: string | null): string {
	if (iso === null) return "—";
	const when = new Date(iso).getTime();
	if (Number.isNaN(when)) return "—";
	const seconds = Math.round((when - Date.now()) / 1000);
	const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
	if (Math.abs(seconds) < 60) return format.format(seconds, "second");
	const minutes = Math.round(seconds / 60);
	if (Math.abs(minutes) < 60) return format.format(minutes, "minute");
	const hours = Math.round(minutes / 60);
	if (Math.abs(hours) < 24) return format.format(hours, "hour");
	return format.format(Math.round(hours / 24), "day");
}
