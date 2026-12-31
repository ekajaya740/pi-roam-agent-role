// The server: the files are the source of truth, so the plugin installs the bundled roles, refreshes the catalog
// artifact and the skill whenever a role or the disabled list changes, and serves the page's read and toggle routes.
import { type FSWatcher, watch } from "node:fs";
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import {
	clearUsage,
	createRole,
	disabledNames,
	installBundled,
	paths,
	readCatalog,
	recordUsage,
	refresh,
	usageSummary,
	writeDisabled,
	writeRoleModel,
} from "./catalog.ts";
import { CATALOG_PATH, MODEL_PATH, STATS_PATH, TOGGLE_PATH } from "./contract.ts";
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
						const body = await sameOriginJson(request);
						if ("kind" in body) return body;
						const name = body.value.name;
						const disabled = body.value.disabled;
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
				[`POST ${MODEL_PATH}`]: {
					public: true,
					handler: async (request) => {
						const body = await sameOriginJson(request);
						if ("kind" in body) return body;
						const name = body.value.name;
						if (typeof name !== "string" || name.trim() === "")
							return { kind: "error", status: 400, message: "name is required" };
						const rawModel = body.value.model;
						const creating = body.value.create === true;
						if (rawModel !== null && typeof rawModel !== "string")
							return { kind: "error", status: 400, message: "model must be provider/model or null" };
						if (rawModel === undefined && !creating)
							return { kind: "error", status: 400, message: "model is required (provider/model or null)" };
						const rawThinking = body.value.thinkingLevel;
						if (rawThinking !== undefined && rawThinking !== null && typeof rawThinking !== "string")
							return { kind: "error", status: 400, message: "thinkingLevel must be a string or null" };
						const model = typeof rawModel === "string" ? rawModel.trim() : null;
						const thinkingLevel =
							typeof rawThinking === "string" ? rawThinking : rawThinking === null ? null : undefined;
						const result = creating
							? createRole({
									name,
									description: typeof body.value.description === "string" ? body.value.description : "",
									model,
									thinkingLevel,
								})
							: writeRoleModel(name, model, thinkingLevel);
						if (!result.ok) return { kind: "error", status: 400, message: result.error };
						refresh();
						return { kind: "json", value: readCatalog() as unknown as Json };
					},
				},
				[`GET ${STATS_PATH}`]: {
					public: true,
					handler: async () => ({ kind: "json", value: usageSummary() as unknown as Json }),
				},
				[`POST ${STATS_PATH}`]: {
					public: true,
					handler: async (request) => {
						const body = await sameOriginJson(request);
						if ("kind" in body) return body;
						if (body.value.clear === true) {
							clearUsage();
							return { kind: "json", value: usageSummary() as unknown as Json };
						}
						const role = typeof body.value.role === "string" ? body.value.role : null;
						const model = typeof body.value.model === "string" ? body.value.model : undefined;
						const via = typeof body.value.via === "string" ? body.value.via : "picker";
						const session = nonEmpty(body.value.session);
						const conversation = nonEmpty(body.value.conversation);
						if (role === null && model === undefined)
							return { kind: "error", status: 400, message: "role or model is required" };
						recordUsage({
							role,
							via,
							...(model === undefined ? {} : { model }),
							...(session === undefined ? {} : { session }),
							...(conversation === undefined ? {} : { conversation }),
						});
						return { kind: "json", value: usageSummary() as unknown as Json };
					},
				},
			},
		});
	});
});

/** A value the body carries as a non-empty string, else undefined. */
function nonEmpty(value: unknown): string | undefined {
	return typeof value === "string" && value !== "" ? value : undefined;
}

/**
 * A public route must not let another site write through loopback: a cross-origin post or a form-encoded one is refused;
 * the app sends same-origin JSON. Answers the body's object, or the error response to return.
 */
async function sameOriginJson(request: {
	readonly headers: Headers;
	readonly origin: string;
	json(): Promise<unknown>;
}): Promise<{ kind: "error"; status: number; message: string } | { value: Record<string, unknown> }> {
	const origin = request.headers.get("origin");
	if (origin !== null && origin !== request.origin)
		return { kind: "error", status: 403, message: "cross-origin request refused" };
	const type = request.headers.get("content-type")?.toLowerCase() ?? "";
	if (!type.startsWith("application/json"))
		return { kind: "error", status: 415, message: "content-type must be application/json" };
	const body = await request.json();
	if (typeof body !== "object" || body === null || Array.isArray(body))
		return { kind: "error", status: 400, message: "body must be an object" };
	return { value: body as Record<string, unknown> };
}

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
