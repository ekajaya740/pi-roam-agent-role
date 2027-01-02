// A tool that spawns a subagent at a role's route and retries once with the fallback model when the native spawn
// refuses the primary model. It delegates to the native spawn tool through `executeTool`; it does not reimplement
// spawning.

import type { Context } from "@earendil-works/pi-roam/v1";
import { arr, bool, map, obj, oneOf, opt, str, unknown } from "@earendil-works/pi-roam/v1";
import type { ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Catalog, readCatalog } from "./catalog.ts";
import { choice, type ModelsLike } from "./route.ts";

export { choice } from "./route.ts";

/** The native subagent tool this wrapper delegates to. */
const NATIVE_SPAWN = "pi__subagents__tools__spawn";
const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** The wrapper's arguments: native spawn's, with model selectors as strings, a role and a fallback. */
const Args = obj({
	name: str({ min: 1, max: 200 }),
	task: str({ min: 1 }),
	role: opt(str({ min: 1, max: 100 })),
	model: opt(str()),
	fallbackModel: opt(str()),
	thinking: opt(oneOf(...THINKING)),
	context: opt(oneOf("fresh", "fork")),
	tools: opt(arr(str())),
	wait: opt(bool()),
	once: opt(bool()),
});

/** Text of a spawn answer that says the model itself was refused (not offered here, unavailable). */
const REFUSED = /not offered|isn't available|is not available|model .* unavailable/i;
/**
 * Text of a spawn answer that says the model's provider failed in a way another model (on another provider) may get
 * past: a rate limit or busy upstream, the router rejecting or losing the model, or a server error. Bad input and
 * bad credentials stay out: they fail on any model the same way.
 */
const PROVIDER_FAILED =
	/(?<![a-z0-9])(?:429|500|502|503|504|520|524|525)(?![a-z0-9])|rate[ _-]?limit|too many requests|temporarily busy|temporarily unavailable|upstream[_ ]unavailable|upstream[_ ]rejected|upstream provider rejected|overloaded|server_busy|servers are currently busy|at capacity|high demand|provider.?returned.?(?:an.?)?error|upstream.?request.?failed|provider finish_reason: error|provider stopped with: error|returned an empty response|stream ended before|ended without|upstream.?connect|connection.?refused|connection.?reset|connection.?closed|socket hang up|fetch failed|network.?error|timed out|timeout|ECONNRESET|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN/i;

/**
 * Whether a failed native spawn may be retried with the fallback model: the model was refused, or its provider failed
 * on the model (rate limited, busy, rejected or unavailable) — not a failure of the request itself.
 */
export function refused(result: {
	readonly isError: boolean;
	readonly diagnostics: readonly { readonly message?: string }[];
}): boolean {
	if (!result.isError) return false;
	const text = result.diagnostics.map((item) => item.message ?? "").join(" ");
	return REFUSED.test(text) || PROVIDER_FAILED.test(text);
}

/** A role's model, fallback and thinking level, read from the catalog for a spawn. */
export type RoleRoute = {
	readonly name: string;
	readonly model?: string;
	readonly fallbackModel?: string;
	readonly thinkingLevel?: string;
};

/** Resolves a role name from the catalog; a missing or disabled role is the error the tool answers. */
export function roleRoute(role: string, catalog: Catalog): { readonly route: RoleRoute } | { readonly error: string } {
	const wanted = role.trim().toLowerCase();
	const found = catalog.roles.find((item) => item.name === wanted);
	if (found === undefined) return { error: `no role named ${role}` };
	if (!found.enabled) return { error: `role ${role} is disabled in ~/.config/pi/roles.json` };
	return {
		route: {
			name: found.name,
			...(found.model === undefined ? {} : { model: found.model }),
			...(found.fallbackModel === undefined ? {} : { fallbackModel: found.fallbackModel }),
			...(found.thinkingLevel === undefined ? {} : { thinkingLevel: found.thinkingLevel }),
		},
	};
}

/** The wrapper: the primary spawn, then one retry with the fallback if the model was refused. */
export function spawnWithFallback() {
	return defineTool({
		name: "role_spawn_with_fallback",
		description:
			"Spawns a subagent with the native subagent tool. Give `role` (a role name from the roles skill, such as `smol` or `task`) to use that role's model, thinking level and fallback model, or give `model` (provider/model) and `fallbackModel` directly; `model`, `fallbackModel` and `thinking` override the role's. If the spawn fails on the model — Pi refuses it as not offered, or its provider rate limits, busies or rejects it — retries once with the fallback model. Answers what native spawn answered, plus `retried`, and the `role` and `model` it used.",
		parameters: Args,
		structuredOutputSchema: map(unknown()),
		direct: true,
		scope: "main",
		execute: async (args, api: ToolExecutionApi, context: Context) => {
			const { role, model, fallbackModel, thinking: asked, ...rest } = args;
			let chosen = model;
			let fallback = fallbackModel;
			let thinking: string | undefined = asked;
			let roleName: string | undefined;
			if (role !== undefined) {
				const resolved = roleRoute(role, readCatalog());
				if ("error" in resolved) {
					return answered({ error: resolved.error, role, isError: true } as never);
				}
				roleName = resolved.route.name;
				chosen = chosen ?? resolved.route.model;
				fallback = fallback ?? resolved.route.fallbackModel;
				thinking = thinking ?? resolved.route.thinkingLevel;
			}
			const base = {
				...rest,
				...(rest.tools === undefined ? {} : { tools: [...rest.tools] }),
			};
			const native = {
				...base,
				...(chosen === undefined ? {} : { model: choice(chosen, thinking, api.models as unknown as ModelsLike) }),
			} as unknown as never;
			let result = await api.executeTool(NATIVE_SPAWN, native, context, { wait: true });
			let retried = false;
			let used = chosen;
			if (refused(result) && fallback !== undefined) {
				retried = true;
				used = fallback;
				const retry = {
					...base,
					model: choice(fallback, thinking, api.models as unknown as ModelsLike),
				} as unknown as never;
				result = await api.executeTool(NATIVE_SPAWN, retry, context, { wait: true });
			}
			const value = result.structuredOutput;
			const diagnostics = result.diagnostics
				.map((item) => item.message ?? "")
				.filter((message) => message !== "")
				.join("; ");
			const routing = {
				...(roleName === undefined ? {} : { role: roleName }),
				...(used === undefined ? {} : { model: used }),
			};
			const body =
				typeof value === "object" && value !== null && !Array.isArray(value)
					? { ...value, retried, ...routing }
					: {
							...(value === undefined ? {} : { value }),
							...(diagnostics === "" ? {} : { error: diagnostics }),
							...(result.isError ? { isError: true as const } : {}),
							retried,
							...routing,
						};
			return answered(body as never);
		},
	});
}
