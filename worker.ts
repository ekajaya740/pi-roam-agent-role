// The worker facet: the spawn wrapper and the task lookup are installed with the plugin, not behind a switch.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { rolePlugin } from "./plugin.ts";
import { roleForTask } from "./role-tool.ts";
import { spawnWithFallback } from "./spawn-tool.ts";

export default defineFacet((host) => {
	// The session id (for usage statistics) comes from the worker's runtime, a registry: a registry is read from an
	// object's `self` (a facet's setup only contributes), so the tools come from a host-lifetime object of their own.
	contribute(host, rolePlugin.id("tools"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		self.contribute(HarnessPlugins, [
			defineExtension({ name: rolePlugin.id("spawn"), tools: [spawnWithFallback(session)] }),
			defineExtension({ name: rolePlugin.id("task"), tools: [roleForTask()] }),
		]);
	});
});
