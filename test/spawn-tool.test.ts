import assert from "node:assert/strict";
import { test } from "node:test";
import { choice, refused } from "../spawn-tool.ts";

const models = {
	getProvider: () => undefined,
	getProviders: () => [{ id: "uuid", name: "Compatible endpoint" }],
	getModels: () => [
		{ id: "deepseek", provider: "uuid" },
		{ id: "other", provider: "uuid" },
	],
};

test("a provider display name resolves to the provider id", () => {
	assert.deepEqual(choice("console-ollama-cloud/deepseek", "high", models), {
		provider: "uuid",
		model: "deepseek",
		thinking: "high",
	});
});

test("a named provider resolves directly", () => {
	const direct = {
		getProvider: (id: string) => (id === "acme" ? { id: "acme" } : undefined),
		getProviders: () => [],
		getModels: () => [],
	};
	assert.equal(choice("acme/model", undefined, direct).provider, "acme");
});

test("a model offered by exactly one provider resolves that provider", () => {
	const inferred = {
		getProvider: () => undefined,
		getProviders: () => [],
		getModels: () => [{ id: "unique", provider: "only" }],
	};
	assert.equal(choice("name/unique", undefined, inferred).provider, "only");
});

test("only a model refusal or a provider failure on the model is retryable", () => {
	assert.equal(refused({ isError: true, diagnostics: [{ message: "model x is not offered to session y" }] }), true);
	assert.equal(refused({ isError: false, diagnostics: [{ message: "model x is not offered" }] }), false);
	assert.equal(refused({ isError: true, diagnostics: [{ message: "the task was not sent" }] }), false);
});

test("a provider that rate limits, rejects or loses the model is retryable", () => {
	const failure = (message: string) => refused({ isError: true, diagnostics: [{ message }] });
	assert.equal(
		failure(
			'429: {"message":"The upstream provider is temporarily busy. Please try again shortly. (request id: 202701020847251547536508268d9d6NDYnHnBN)","type":"rate_limit_error","code":"rate_limit_exceeded"}',
		),
		true,
	);
	assert.equal(
		failure(
			'400: {"message":"The upstream provider rejected this request. Please check the request parameters and content. (request id: 202701020847278064309068268d9d674nAccOp)","type":"invalid_request_error","code":"upstream_rejected_request"}',
		),
		true,
	);
	assert.equal(failure('503: {"error":{"code":"upstream_unavailable"}}'), true);
	assert.equal(failure("provider returned error"), true);
	assert.equal(failure("model is at capacity"), true);
});

test("a bad request or bad credential is not retryable", () => {
	const failure = (message: string) => refused({ isError: true, diagnostics: [{ message }] });
	assert.equal(failure("401: invalid api key"), false);
	assert.equal(failure("insufficient_quota: out of budget"), false);
	assert.equal(failure("400: messages must not be empty"), false);
});
