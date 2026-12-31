// The plugin's texts people read: the Models hub's command and the `/model` completion.
import { rolePlugin } from "./plugin.ts";

export const messages = rolePlugin.messages({
	en: {
		modelCommand: "Model…",
		modelSearch: "/model",
		roleSearch: "Change role",
		modelHint: "Change the model or role of this conversation",
		commandsTitle: "Commands",
	},
	de: {
		modelCommand: "Modell…",
		modelSearch: "/model",
		roleSearch: "Rolle wechseln",
		modelHint: "Modell oder Rolle dieses Gesprächs wechseln",
		commandsTitle: "Befehle",
	},
});
