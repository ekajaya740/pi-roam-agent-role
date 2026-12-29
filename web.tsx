// The Roles app: reads the resolved catalog from the plugin's route, and toggles a role's disabled state.
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AddIcon, appView, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { CATALOG_PATH, RoleApp, TOGGLE_PATH } from "./contract.ts";
import { messages } from "./messages.ts";

type CatalogRole = {
	readonly name: string;
	readonly description: string;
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

export default defineFacet((_host, self) => {
	appView(self, {
		id: RoleApp,
		title: messages.message("app"),
		icon: AddIcon,
		component: RolesApp,
	});
	self.contribute(Translations, messages.translations);
});

function RolesApp() {
	const { t } = useMessages(messages);
	const [catalog, setCatalog] = useState<Catalog | undefined>();
	const [error, setError] = useState<string | undefined>();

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

	return (
		<Stack gap="small">
			<Text data-roles-title>{t("roles")}</Text>
			{catalog.roles.length === 0 && <Text data-roles-empty>{t("noRoles")}</Text>}
			{catalog.roles.map((role) => (
				<Stack key={role.name} gap="small">
					<Text data-role-name>{role.name}</Text>
					<Text>{role.description}</Text>
					<Text>
						{role.tools === undefined ? "tools: full access" : `tools: ${role.tools.join(", ")}`}
						{role.model === undefined ? "" : ` · model: ${role.model}`}
						{role.fallbackModel === undefined ? "" : ` · fallback: ${role.fallbackModel}`}
						{role.source === "user" ? " · user" : " · bundled"}
					</Text>
					<Text>{role.path}</Text>
					<Button pending={false} onClick={() => void toggle(role)}>
						{role.enabled ? t("enabled") : t("disabled")}
					</Button>
				</Stack>
			))}
			{catalog.findings.length > 0 && <Text>{t("findings")}</Text>}
			{catalog.findings.map((finding) => (
				<Text key={`${finding.file}:${finding.message}`}>
					{finding.level}: {finding.file} — {finding.message}
				</Text>
			))}
			{error !== undefined && <Text>{error}</Text>}
		</Stack>
	);
}
