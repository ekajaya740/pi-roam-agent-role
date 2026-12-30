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

test("a use's session and conversation are kept, and a foreign one is dropped", () => {
	const text = [
		JSON.stringify({
			at: "2026-12-30T10:00:00.000Z",
			role: "smol",
			via: "picker",
			session: "session-a",
			conversation: "main",
		}),
		JSON.stringify({ at: "2026-12-30T11:00:00.000Z", role: "plan", via: "spawn", session: 7, conversation: "" }),
	].join("\n");
	assert.deepEqual(parseUsage(text), [
		{
			at: "2026-12-30T10:00:00.000Z",
			role: "smol",
			via: "picker",
			session: "session-a",
			conversation: "main",
		},
		{ at: "2026-12-30T11:00:00.000Z", role: "plan", via: "spawn" },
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

test("a summary counts each session's roles, most recent session first, unrecorded ones last", () => {
	const events = parseUsage(
		[
			usageLine({ at: "2026-12-30T10:00:00.000Z", role: "smol", via: "picker", session: "session-a" }),
			usageLine({ at: "2026-12-30T11:00:00.000Z", role: "plan", via: "picker", session: "session-b" }),
			usageLine({ at: "2026-12-30T12:00:00.000Z", role: "smol", via: "session", session: "session-a" }),
			usageLine({ at: "2026-12-30T09:00:00.000Z", role: "plan", via: "picker" }),
			usageLine({
				at: "2026-12-30T13:00:00.000Z",
				role: null,
				model: "acme/deepseek",
				via: "model",
				session: "session-b",
			}),
		].join("\n"),
	);
	const summary = summarize(events, ["default", "smol", "plan"]);
	assert.deepEqual(
		summary.sessions.map((row) => [row.session, row.total, row.lastUsedAt]),
		[
			["session-b", 2, "2026-12-30T13:00:00.000Z"],
			["session-a", 2, "2026-12-30T12:00:00.000Z"],
			[null, 1, "2026-12-30T09:00:00.000Z"],
		],
	);
	const sessionA = summary.sessions.find((row) => row.session === "session-a");
	assert.deepEqual(
		sessionA?.roles.map((row) => [row.role, row.uses]),
		[["smol", 2]],
	);
	assert.deepEqual(sessionA?.roles[0]?.byVia, { picker: 1, session: 1 });
	const sessionB = summary.sessions.find((row) => row.session === "session-b");
	assert.deepEqual(
		sessionB?.roles.map((row) => [row.role, row.uses]),
		[
			["acme/deepseek", 1],
			["plan", 1],
		],
	);
	assert.equal(summary.roles.find((row) => row.role === "smol")?.sessions, 1);
	assert.equal(summary.roles.find((row) => row.role === "plan")?.sessions, 1);
	assert.equal(summary.roles.find((row) => row.role === "default")?.sessions, 0);
});

test("an empty usage file summarizes to every role at zero", () => {
	const summary = summarize([], ["default", "smol"]);
	assert.equal(summary.total, 0);
	assert.deepEqual(summary.sessions, []);
	assert.deepEqual(
		summary.roles.map((row) => [row.role, row.uses, row.lastUsedAt]),
		[
			["default", 0, null],
			["smol", 0, null],
		],
	);
});
