// The Roles app: omp's model hub, one row per routing slot. Reads the resolved catalog from the plugin's route and
// toggles a role's disabled state.
import { Button, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AddIcon, appView, Components, command, componentOf, useMessages } from "@earendil-works/pi-roam/v1/web";
import { ComposerFooterView, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import { ModelCommand, modelCompletion, RoleFooter, RolePicker } from "./composer.tsx";
import { CATALOG_PATH, RoleApp, TOGGLE_PATH } from "./contract.ts";
import { messages } from "./messages.ts";
import { resolveTask } from "./tasks.ts";
import styles from "./web.module.css";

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

type Tab = "all" | "chat" | "kind";

export default defineFacet((_host, self) => {
	appView(self, {
		id: RoleApp,
		title: messages.message("app"),
		icon: AddIcon,
		component: RolesApp,
	});
	self.contribute(Translations, messages.translations);
	// omp's model hub replaces the composer's model/thinking switchers with one role switcher.
	self.contribute(Components, [componentOf(ComposerFooterView, RoleFooter, { replaces: true })]);
	composerPart(self, { slot: "footer", part: "ekajaya.role", component: RolePicker });
	// Model…: the command menu's way to the hub, as omp's `/model`.
	command(self, ModelCommand);
	// `/model` in the composer: its `/` completion, and Enter on that draft opens the hub.
	modelCompletion(self);
});

function RolesApp() {
	const { t } = useMessages(messages);
	const [catalog, setCatalog] = useState<Catalog | undefined>();
	const [error, setError] = useState<string | undefined>();
	const [tab, setTab] = useState<Tab>("all");
	const [task, setTask] = useState("");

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
		<Button key={id} data-active={tab === id} pending={false} onClick={() => setTab(id)}>
			{`${label} ${count}`}
		</Button>
	);
	const resolved = task.trim() === "" ? undefined : resolveTask(catalog.roles, task);

	return (
		<div className={styles.app}>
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
			<div className={styles.tabs} data-roles-tabs>
				{tabButton("all", t("all"), catalog.roles.length)}
				{tabButton("chat", t("chat"), chat.length)}
				{tabButton("kind", t("kinds"), kinds.length)}
			</div>
			{groups.map((group) => (
				<div key={group.id}>
					<div className={styles.groupHead}>
						<span>{`${group.id === "chat" ? "Chat roles" : "Kind roles"} ${group.roles.length}`}</span>
						<span>{t("model")}</span>
						<span>{t("thinking")}</span>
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
						</div>
					))}
				</div>
			))}
			{catalog.findings.length > 0 && <Text>{t("findings")}</Text>}
			{catalog.findings.map((finding) => (
				<Text key={`${finding.file}:${finding.message}`}>
					{finding.level}: {finding.file} — {finding.message}
				</Text>
			))}
			{error !== undefined && <Text>{error}</Text>}
		</div>
	);
}
