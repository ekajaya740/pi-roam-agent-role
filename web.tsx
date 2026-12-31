// The plugin's page side: omp's Models hub in the composer, its Model… command and the `/model` completion.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, command, componentOf } from "@earendil-works/pi-roam/v1/web";
import { ComposerFooterView, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { ModelCommand, modelCompletion, RoleFooter, RolePicker } from "./composer.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// omp's model hub replaces the composer's model/thinking switchers with one role switcher.
	self.contribute(Components, [componentOf(ComposerFooterView, RoleFooter, { replaces: true })]);
	composerPart(self, { slot: "footer", part: "ekajaya.role", component: RolePicker });
	// Model…: the command menu's way to the hub, as omp's `/model`.
	command(self, ModelCommand);
	// `/model` in the composer: its `/` completion, and Enter on that draft opens the hub.
	modelCompletion(self);
});
