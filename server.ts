// The server: the files are the source of truth, so the plugin installs the bundled roles, refreshes the catalog
// artifact and the skill whenever a role or the disabled list changes, and serves the page's read and toggle routes.
import { type FSWatcher, watch } from "node:fs";
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { disabledNames, installBundled, paths, readCatalog, refresh, writeDisabled } from "./catalog.ts";
import { CATALOG_PATH, TOGGLE_PATH } from "./contract.ts";
import { rolePlugin } from "./plugin.ts";

/** The catalog as the route sends it: JSON, not the readonly shape the file model keeps. */
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export default defineFacet((host) => {
	installBundled();
	refresh();

	contribute(host, rolePlugin.id("routes"), (self) => {
		// The watchers are this object's native: a reload closes them with it. A watcher left open would keep the old
		// code refreshing after the plugin was replaced.
		self.open(
			async () => watchRoles(),
			(watchers) => watchers.close(),
		);
		self.contribute(Http, {
			routes: {
				[`GET ${CATALOG_PATH}`]: {
					public: true,
					handler: async () => ({ kind: "json", value: readCatalog() as unknown as Json }),
				},
				[`POST ${TOGGLE_PATH}`]: {
					public: true,
					handler: async (request) => {
						// A public route must not let another site flip roles through loopback: a cross-origin post or a
						// form-encoded one is refused; the app sends same-origin JSON.
						const origin = request.headers.get("origin");
						if (origin !== null && origin !== request.origin)
							return { kind: "error", status: 403, message: "cross-origin request refused" };
						const type = request.headers.get("content-type")?.toLowerCase() ?? "";
						if (!type.startsWith("application/json"))
							return { kind: "error", status: 415, message: "content-type must be application/json" };
						const body = await request.json();
						if (typeof body !== "object" || body === null || Array.isArray(body))
							return { kind: "error", status: 400, message: "body must be an object" };
						const name = (body as Record<string, unknown>).name;
						const disabled = (body as Record<string, unknown>).disabled;
						if (typeof name !== "string" || typeof disabled !== "boolean")
							return { kind: "error", status: 400, message: "name and disabled are required" };
						const names = new Set(disabledNames());
						if (disabled) names.add(name);
						else names.delete(name);
						writeDisabled([...names]);
						refresh();
						return { kind: "json", value: readCatalog() as unknown as Json };
					},
				},
			},
		});
	});
});

/** Refreshes on any change under the roles folder or the settings file, coalesced; its watchers close together. */
function watchRoles(): { readonly close: () => void } {
	let timer: NodeJS.Timeout | undefined;
	const schedule = () => {
		if (timer !== undefined) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = undefined;
			try {
				refresh();
			} catch (error) {
				console.error("pi-roam-agent-role: refresh failed", error);
			}
		}, 150);
		timer.unref();
	};
	const watchers: FSWatcher[] = [];
	try {
		watchers.push(watch(paths.root, { recursive: true }, schedule));
	} catch {
		// A folder that does not exist yet is created by installBundled; watching it is best effort.
	}
	try {
		watchers.push(watch(paths.settings, schedule));
	} catch {
		// No settings file yet: the page creates it on the first toggle.
	}
	return {
		close: () => {
			if (timer !== undefined) clearTimeout(timer);
			for (const watcher of watchers) watcher.close();
		},
	};
}
