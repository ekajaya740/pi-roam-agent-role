// The plugin's texts people read: the app's title, the hub's tabs and a role row's labels.
import { rolePlugin } from "./plugin.ts";

export const messages = rolePlugin.messages({
	en: {
		app: "Roles",
		roles: "Roles",
		all: "All",
		chat: "Chat",
		kinds: "Kinds",
		model: "Model",
		thinking: "Thinking",
		auto: "auto",
		disabled: "Disabled",
		enabled: "Enabled",
		findings: "Validation findings",
		noRoles: "No role files found.",
		file: "File",
	},
	de: {
		app: "Rollen",
		roles: "Rollen",
		all: "Alle",
		chat: "Chat",
		kinds: "Arten",
		model: "Modell",
		thinking: "Denken",
		auto: "auto",
		disabled: "Deaktiviert",
		enabled: "Aktiviert",
		findings: "Prüfbefunde",
		noRoles: "Keine Rollendateien gefunden.",
		file: "Datei",
	},
});
