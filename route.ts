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
	return {
		provider: providerId(parsed, models) ?? parsed.named,
		model: parsed.modelId,
		thinking: thinkingOf(thinking),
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
	const level = thinkingOf(thinking);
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
