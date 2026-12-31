// The worker facet: the spawn wrapper and the task lookup are installed with the plugin, not behind a switch.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { rolePlugin } from "./plugin.ts";
import { roleForTask } from "./role-tool.ts";
import { spawnWithFallback } from "./spawn-tool.ts";

export default defineFacet((host) => {
	contribute(host, rolePlugin.id("tools"), (self) => {
		self.contribute(HarnessPlugins, [
			defineExtension({ name: rolePlugin.id("spawn"), tools: [spawnWithFallback()] }),
			defineExtension({ name: rolePlugin.id("task"), tools: [roleForTask()] }),
		]);
	});
});
