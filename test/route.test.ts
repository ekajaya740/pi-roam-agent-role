import assert from "node:assert/strict";
import { test } from "node:test";
import { checkModel, choice, type ModelsLike, modelTypeOf, thinkingOn } from "../route.ts";

const models: ModelsLike = {
	getProvider: (id) => (id === "acme-uuid" ? { id: "acme-uuid" } : undefined),
	getProviders: () => [{ id: "acme-uuid", name: "acme" }],
	getModels: () => [{ id: "deepseek-v4", provider: "acme-uuid" }],
	getModel: (provider, id) => (provider === "acme-uuid" && id === "deepseek-v4" ? { id } : undefined),
	getModelOfType: (type, provider, id) =>
		provider === "acme-uuid" && type === "image" && id === "pic-model" ? { id } : undefined,
};

test("a chat model is available when this session's provider offers it", () => {
	assert.deepEqual(checkModel("acme/deepseek-v4", "high", "chat", models), {
		provider: "acme-uuid",
		model: "deepseek-v4",
		thinking: "high",
		available: true,
	});
	const missing = checkModel("acme/missing", undefined, "chat", models);
	assert.equal(missing.available, false);
	assert.equal(missing.thinking, "medium");
	assert.match(String(missing.note), /not offered by this session's providers/);
});

test("kind models are checked as their own type, and a kind Pi has no type for stays unchecked", () => {
	assert.equal(checkModel("acme/pic-model", undefined, "image", models).available, true);
	assert.equal(checkModel("acme/pic-model", undefined, "classifier", models).available, false);
	const web = checkModel("web/parallel", undefined, undefined, models);
	assert.equal(web.available, "unchecked");
	assert.equal(web.provider, "web");
	assert.equal(web.model, "parallel");
});

test("a role's model type follows its kind and name", () => {
	assert.equal(modelTypeOf({ kind: "chat", name: "commit" }), "chat");
	assert.equal(modelTypeOf({ kind: "kind", name: "image" }), "image");
	assert.equal(modelTypeOf({ kind: "kind", name: "judge" }), "classifier");
	assert.equal(modelTypeOf({ kind: "kind", name: "web" }), undefined);
	assert.equal(modelTypeOf({ kind: "kind", name: "speech" }), undefined);
});

test("a selector that is not provider/model is refused by choice and flagged by checkModel", () => {
	assert.throws(() => choice("no-slash", undefined, models), /provider\/model/);
	const broken = checkModel("no-slash", undefined, "chat", models);
	assert.equal(broken.available, false);
	assert.match(String(broken.note), /provider\/model/);
});

test("xhigh and max clamp to the top level each model offers", () => {
	// A DeepSeek-style model offers `max` (not `xhigh`); a model whose top is `xhigh` offers no `max`.
	const thinkingModels: ModelsLike = {
		getProvider: (id) => (id === "deep" || id === "anth" ? { id } : undefined),
		getProviders: () => [
			{ id: "deep", name: "deep" },
			{ id: "anth", name: "anth" },
		],
		getModels: () => [
			{ id: "d-max", provider: "deep" },
			{ id: "a-x", provider: "anth" },
		],
		getModel: (provider, id) =>
			provider === "deep" && id === "d-max"
				? { id, reasoning: true, thinkingLevelMap: { max: "max" } }
				: provider === "anth" && id === "a-x"
					? { id, reasoning: true, thinkingLevelMap: { xhigh: "xhigh" } }
					: undefined,
	};
	assert.equal(thinkingOn("deep", "d-max", "xhigh", thinkingModels), "max");
	assert.equal(thinkingOn("deep", "d-max", "max", thinkingModels), "max");
	assert.equal(thinkingOn("anth", "a-x", "max", thinkingModels), "xhigh");
	assert.equal(thinkingOn("anth", "a-x", "xhigh", thinkingModels), "xhigh");
	assert.equal(thinkingOn("deep", "d-max", "low", thinkingModels), "low");
	assert.equal(thinkingOn("deep", "unknown", "xhigh", thinkingModels), "xhigh");
	assert.equal(checkModel("deep/d-max", "xhigh", "chat", thinkingModels).thinking, "max");
	assert.equal(choice("anth/a-x", "max", thinkingModels).thinking, "xhigh");
});
