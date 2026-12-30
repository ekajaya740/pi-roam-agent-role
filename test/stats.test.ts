import assert from "node:assert/strict";
import { test } from "node:test";
import { parseUsage, summarize, usageLine } from "../stats.ts";

test("usage lines parse, and a torn or foreign line is skipped", () => {
	const text = [
		usageLine({ at: "2026-12-30T10:00:00.000Z", role: "smol", via: "picker" }),
		"{not json",
		"",
		JSON.stringify({ at: "2026-12-30T11:00:00.000Z", role: null, model: "acme/deepseek", via: "model" }),
		JSON.stringify({ at: "2026-12-30T12:00:00.000Z" }),
		"42",
	].join("\n");
	const events = parseUsage(text);
	assert.deepEqual(events, [
		{ at: "2026-12-30T10:00:00.000Z", role: "smol", via: "picker" },
		{ at: "2026-12-30T11:00:00.000Z", role: null, via: "model", model: "acme/deepseek" },
	]);
});

test("a summary counts uses per role, its last use and how each was used, busiest first", () => {
	const events = parseUsage(
		[
			usageLine({ at: "2026-12-30T10:00:00.000Z", role: "smol", via: "picker" }),
			usageLine({ at: "2026-12-30T12:00:00.000Z", role: "smol", via: "spawn" }),
			usageLine({ at: "2026-12-30T11:00:00.000Z", role: "plan", via: "picker" }),
			usageLine({ at: "2026-12-30T09:00:00.000Z", role: "plan", via: "picker" }),
			usageLine({ at: "2026-12-30T13:00:00.000Z", role: null, model: "acme/deepseek", via: "model" }),
		].join("\n"),
	);
	const summary = summarize(events, ["default", "smol", "plan", "slow"]);
	assert.equal(summary.total, 5);
	assert.deepEqual(
		summary.roles.map((row) => [row.role, row.uses]),
		[
			["smol", 2],
			["plan", 2],
			["acme/deepseek", 1],
			["default", 0],
			["slow", 0],
		],
	);
	const smol = summary.roles.find((row) => row.role === "smol");
	assert.equal(smol?.lastUsedAt, "2026-12-30T12:00:00.000Z");
	assert.deepEqual(smol?.byVia, { picker: 1, spawn: 1 });
});

test("an empty usage file summarizes to every role at zero", () => {
	const summary = summarize([], ["default", "smol"]);
	assert.equal(summary.total, 0);
	assert.deepEqual(
		summary.roles.map((row) => [row.role, row.uses, row.lastUsedAt]),
		[
			["default", 0, null],
			["smol", 0, null],
		],
	);
});
