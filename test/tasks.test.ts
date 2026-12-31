import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveTask, stem, type TaskRole } from "../tasks.ts";

const role = (name: string, description: string, extra: Partial<TaskRole> = {}): TaskRole => ({
	name,
	description,
	...extra,
});

const roles: readonly TaskRole[] = [
	role("default", "Normal interactive turns and the main-session default."),
	role("smol", "Fast, low-cost utility work and the default handoff target.", { annotation: "Fast" }),
	role("slow", "Difficult reasoning and review where extra latency is acceptable.", { annotation: "Thinking" }),
	role("vision", "Image inspection when a vision-capable model is needed."),
	role("plan", "Architecture and planning in plan mode.", { annotation: "Architect" }),
	role("commit", "Commit-message generation."),
	role("tiny", "Very small background work such as titles, memory helpers and speech cleanup."),
	role("memory", "Memory extraction and consolidation helpers."),
	role("task", "General subagent work when an agent does not name another model.", { annotation: "Subtask" }),
	role("advisor", "Independent review model that watches a session and sends notes back."),
	role("widget", "Generating live status widgets for long-running background jobs.", { annotation: "Job widgets" }),
	role("image", "Image generation models.", { annotation: "Image generation" }),
	role("judge", "Fast yes/no judgment for find, tool interceptor rules and eval judge."),
];

test("a task matches a role by its name first", () => {
	const resolution = resolveTask(roles, "commit");
	assert.equal(resolution.kind, "role");
	assert.equal(resolution.kind === "role" && resolution.candidate.role.name, "commit");
	assert.equal(resolution.kind === "role" && resolution.candidate.basis, "name");
});

test("a task phrase matches a role's annotation or description", () => {
	const annotation = resolveTask(roles, "Job widgets");
	assert.equal(annotation.kind === "role" && annotation.candidate.role.name, "widget");
	assert.equal(annotation.kind === "role" && annotation.candidate.basis, "annotation");
	const description = resolveTask(roles, "commit message");
	assert.equal(description.kind === "role" && description.candidate.role.name, "commit");
	assert.equal(description.kind === "role" && description.candidate.basis, "description");
});

test("a task's words match a role's description, endings ignored", () => {
	const title = resolveTask(roles, "title");
	assert.equal(title.kind === "role" && title.candidate.role.name, "tiny");
	assert.equal(title.kind === "role" && title.candidate.basis, "words");
	const subagent = resolveTask(roles, "subagent");
	assert.equal(subagent.kind === "role" && subagent.candidate.role.name, "task");
	const generate = resolveTask(roles, "generate image");
	assert.equal(generate.kind === "role" && generate.candidate.role.name, "image");
});

test("a task that ties answers its candidates instead of guessing", () => {
	const resolution = resolveTask(roles, "review");
	assert.equal(resolution.kind, "ambiguous");
	assert.deepEqual(resolution.kind === "ambiguous" && resolution.candidates.map((candidate) => candidate.role.name), [
		"slow",
		"advisor",
	]);
});

test("a disabled role is reported when only it matches and gives way when an enabled role matches too", () => {
	const disabled = roles.map((item) => (item.name === "commit" ? { ...item, enabled: false } : item));
	const only = resolveTask(disabled, "commit");
	assert.equal(only.kind === "role" && only.candidate.role.name, "commit");
	assert.equal(only.kind === "role" && only.candidate.role.enabled, false);
	const tied = resolveTask(
		[...disabled, role("writer", "Commit-message generation.", { enabled: true })],
		"commit message",
	);
	assert.equal(tied.kind === "role" && tied.candidate.role.name, "writer");
});

test("a task no role names resolves to none", () => {
	assert.equal(resolveTask(roles, "zzz qqq").kind, "none");
	assert.equal(resolveTask(roles, "  ").kind, "none");
});

test("stemming makes plural and gerund forms agree", () => {
	assert.equal(stem("titles"), stem("title"));
	assert.equal(stem("generating"), stem("generation"));
	assert.equal(stem("generate"), stem("generation"));
	assert.equal(stem("planning"), stem("plan"));
});

test("the composer's /model command ignores the editor's zero-width spaces and outer spaces", async () => {
	const { isModelCommand } = await import("../model-command.ts");
	assert.equal(isModelCommand("/model"), true);
	assert.equal(isModelCommand(" /model "), true);
	assert.equal(isModelCommand("\u200b/model\u200b"), true);
	assert.equal(isModelCommand("/model smol"), false);
	assert.equal(isModelCommand("/models"), false);
	assert.equal(isModelCommand("model"), false);
});
