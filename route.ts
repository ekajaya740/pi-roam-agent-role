// Model selection for the worker tools: a role's `provider/model` selector resolved against the session's providers,
// and whether that model is actually offered here, so a caller can check a role's routing.

/** The part of pi-ai's `Models` the tools read: the session's providers and their models. */
export type ModelsLike = {
	getProvider(id: string): { readonly id: string } | undefined;
	getProviders(): readonly { readonly id: string; readonly name: string }[];
	getModels(): readonly { readonly id: string; readonly provider: string }[];
	/** The chat model offered at a provider, when this `Models` can look models up. */
	getModel?(provider: string, id: string): unknown;
	/** The image or classifier model offered at a provider, when this `Models` can look models up. */
	getModelOfType?(type: "image" | "classifier", provider: string, id: string): unknown;
};

/** Pi's model types: chat, image and classifier. Kind roles without one of these are not checked here. */
export type ModelType = "chat" | "image" | "classifier";

/** A `provider/model` selector split at its first slash: the provider as written and the model id. */
export type Selector = { readonly named: string; readonly modelId: string };

/** One model a role routes to, resolved against the session's providers. */
export type Route = {
	readonly provider: string;
	readonly model: string;
	readonly thinking: string;
	/** `true`: offered here; `false`: not offered here; `"unchecked"`: this role's kind has no Pi model type. */
	readonly available: boolean | "unchecked";
	readonly note?: string;
};

export function parseSelector(selector: string): Selector | undefined {
	const slash = selector.indexOf("/");
	if (slash <= 0 || slash === selector.length - 1) return undefined;
	return { named: selector.slice(0, slash), modelId: selector.slice(slash + 1) };
}

/** The thinking level a role runs at: Pi has no `auto`, so an unset or `auto` level runs at `medium`. */
export function thinkingOf(level: string | undefined): string {
	return level === undefined || level === "auto" ? "medium" : level;
}

/** Pi's thinking levels, lowest to highest. */
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/**
 * The levels a pi-ai model offers, from its definition (`getSupportedThinkingLevels`' rule): `xhigh` and `max` only
 * when `thinkingLevelMap` maps them, `off` alone for a model that does not reason, undefined for a model this Models
 * cannot look up or one without its own boolean `reasoning`.
 */
function offeredLevels(model: unknown): readonly string[] | undefined {
	if (typeof model !== "object" || model === null) return undefined;
	const definition = model as { readonly reasoning?: unknown; readonly thinkingLevelMap?: unknown };
	if (typeof definition.reasoning !== "boolean") return undefined;
	if (!definition.reasoning) return ["off"];
	const map: Record<string, unknown> =
		typeof definition.thinkingLevelMap === "object" && definition.thinkingLevelMap !== null
			? (definition.thinkingLevelMap as Record<string, unknown>)
			: {};
	return THINKING_LEVELS.filter((level) => {
		const mapped = map[level];
		if (mapped === null) return false;
		if (level === "xhigh" || level === "max") return mapped !== undefined;
		return true;
	});
}

/**
 * The level a model runs at when asked for `level`: that one where the model offers it, else the next higher offered,
 * else the nearest lower offered (pi-ai's `clampThinkingLevel`); `level` as asked when the model's levels are unknown.
 */
export function clampThinking(level: string, offered: readonly string[] | undefined): string {
	if (offered === undefined || offered.length === 0 || offered.includes(level)) return level;
	const asked = THINKING_LEVELS.indexOf(level as (typeof THINKING_LEVELS)[number]);
	if (asked < 0) return level;
	for (let i = asked; i < THINKING_LEVELS.length; i++) {
		const candidate = THINKING_LEVELS[i];
		if (candidate !== undefined && offered.includes(candidate)) return candidate;
	}
	for (let i = asked - 1; i >= 0; i--) {
		const candidate = THINKING_LEVELS[i];
		if (candidate !== undefined && offered.includes(candidate)) return candidate;
	}
	return offered[0] ?? level;
}

/** The thinking level a provider's model runs at for an asked level: clamped to the levels that model offers. */
export function thinkingOn(provider: string, modelId: string, level: string | undefined, models: ModelsLike): string {
	return clampThinking(thinkingOf(level), offeredLevels(models.getModel?.(provider, modelId)));
}

/** The one id in `ids`, else undefined. */
function unambiguous(ids: readonly string[]): string | undefined {
	const unique = [...new Set(ids)];
	return unique.length === 1 ? unique[0] : undefined;
}

/**
 * The provider thing's id for a selector's provider name: the id itself, a provider whose display name matches, or the
 * only provider offering that model id.
 */
export function providerId(selector: Selector, models: ModelsLike): string | undefined {
	const direct = models.getProvider(selector.named);
	const byName = models.getProviders().find((item) => item.name === selector.named);
	const inferred = unambiguous(
		models
			.getModels()
			.filter((item) => item.id === selector.modelId)
			.map((item) => item.provider),
	);
	return direct?.id ?? byName?.id ?? inferred;
}

/** `provider/model` as native spawn's model choice; the thinking level defaults to medium. */
export function choice(
	selector: string,
	thinking: string | undefined,
	models: ModelsLike,
): {
	provider: string;
	model: string;
	thinking: string;
} {
	const parsed = parseSelector(selector);
	if (parsed === undefined) throw new Error(`model must be provider/model: ${selector}`);
	const provider = providerId(parsed, models) ?? parsed.named;
	return {
		provider,
		model: parsed.modelId,
		thinking: thinkingOn(provider, parsed.modelId, thinking, models),
	};
}

/** The Pi model type a role's model is looked up as: chat roles are chat; `image` and `judge` are kind models. */
export function modelTypeOf(role: { readonly kind: "chat" | "kind"; readonly name: string }): ModelType | undefined {
	if (role.kind === "chat") return "chat";
	if (role.name === "image") return "image";
	if (role.name === "judge") return "classifier";
	return undefined;
}

/** Resolves one selector to its route and checks whether this session's providers offer that model. */
export function checkModel(
	selector: string,
	thinking: string | undefined,
	type: ModelType | undefined,
	models: ModelsLike,
): Route {
	const parsed = parseSelector(selector);
	if (parsed === undefined) {
		return {
			provider: "",
			model: selector,
			thinking: thinkingOf(thinking),
			available: false,
			note: `model must be provider/model: ${selector}`,
		};
	}
	const provider = providerId(parsed, models) ?? parsed.named;
	const level = thinkingOn(provider, parsed.modelId, thinking, models);
	const route = { provider, model: parsed.modelId, thinking: level };
	if (type === undefined) {
		return {
			...route,
			available: "unchecked",
			note: "this role's kind has no Pi model type; check the model at its provider",
		};
	}
	if (type === "chat") {
		if (models.getModel === undefined) {
			return { ...route, available: "unchecked", note: "models cannot be looked up here" };
		}
		if (models.getModel(provider, parsed.modelId) === undefined) {
			return {
				...route,
				available: false,
				note: `${selector} is not offered by this session's providers`,
			};
		}
		return { ...route, available: true };
	}
	if (models.getModelOfType === undefined) {
		return { ...route, available: "unchecked", note: "models cannot be looked up here" };
	}
	if (models.getModelOfType(type, provider, parsed.modelId) === undefined) {
		return {
			...route,
			available: false,
			note: `no ${type} model ${selector} is offered by this session's providers`,
		};
	}
	return { ...route, available: true };
}
