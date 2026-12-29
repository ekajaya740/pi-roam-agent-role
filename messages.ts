// The plugin's texts people read: the app's title and the page's own labels.
import { rolePlugin } from "./plugin.ts";

export const messages = rolePlugin.messages({
	en: {
		app: "Roles",
		roles: "Roles",
		disabled: "Disabled",
		enabled: "Enabled",
		findings: "Validation findings",
		noRoles: "No role files found.",
		file: "File",
	},
	de: {
		app: "Rollen",
		roles: "Rollen",
		disabled: "Deaktiviert",
		enabled: "Aktiviert",
		findings: "Prüfbefunde",
		noRoles: "Keine Rollendateien gefunden.",
		file: "Datei",
	},
});
