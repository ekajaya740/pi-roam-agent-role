// The composer's `/model`: Pi Roam's composer dispatches only `/compact` itself, so the plugin catches the command at
// the composer: its `/` completion offers `model`, and Enter on a draft of exactly `/model` opens the Models hub
// instead of sending the words to the agent.

/** The word `/model` is typed as, without the slash. */
export const MODEL_COMMAND = "model";

/** What a pick of the completion inserts: the command and a space, as `/compact` inserts. */
export const MODEL_INSERT = `/${MODEL_COMMAND} `;

/** Whether a composer field's text is the `/model` command: the editor's zero-width spaces and outer spaces ignored. */
export function isModelCommand(text: string): boolean {
	return text.replaceAll("\u200b", "").trim() === `/${MODEL_COMMAND}`;
}
