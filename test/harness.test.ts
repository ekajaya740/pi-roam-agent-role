// The worker facet with an agent on a faux model: the model is offered `role_for_task` and it answers the role a task
// uses from the role files. The plugin is copied to a folder outside this repository: a plugin root here would hold
// this repository's node_modules, which the plugin build refuses to read from.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

const REPO = fileURLToPath(new URL("../", import.meta.url));

const root = mkdtempSync(join(tmpdir(), "pi-roles-harness-"));
const plugin = join(root, "plugin");
cpSync(REPO, plugin, {
	recursive: true,
	filter: (source) => {
		const name = source.slice(REPO.length);
		return !/^(node_modules|test|\.git)(\/|$)/u.test(name);
	},
});
const dirs = {
	PI_ROAM_ROLES_DIR: join(root, "roles"),
	PI_ROAM_ROLES_SETTINGS: join(root, "roles.json"),
	PI_ROAM_ROLES_CATALOG: join(root, "roles.catalog.json"),
	PI_ROAM_ROLES_USAGE: join(root, "roles.usage.jsonl"),
	PI_ROAM_ROLES_SKILL: join(root, "skills", "pi-roam-roles", "roles", "SKILL.md"),
	PI_ROAM_ROLES_BUNDLED: join(plugin, "roles"),
};
Object.assign(process.env, dirs);
mkdirSync(dirs.PI_ROAM_ROLES_DIR, { recursive: true });
writeFileSync(
	join(dirs.PI_ROAM_ROLES_DIR, "commit.md"),
	"---\nformat: 1\nname: commit\ndescription: Commit-message generation.\nmodel: acme/deepseek-v4\nthinkingLevel: low\n---\n",
);

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [plugin] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});
after(() => rmSync(root, { recursive: true, force: true }));

it("the agent is offered role_for_task and it answers the role a task uses", async () => {
	h.respond([
		fauxAssistantMessage([fauxToolCall("role_for_task", { task: "commit message" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Which role does a commit message use?", context)).status, "done");
	const answer = JSON.parse(h.results()[0]!.text) as Record<string, unknown>;
	assert.equal(answer.role, "commit");
	assert.equal(answer.model, "acme/deepseek-v4");
	assert.equal(answer.thinking, "low");
	assert.equal((answer.route as Record<string, unknown>).available, false);
});

it("a role spawned with the wrapper records the use under this session", async () => {
	h.respond([
		fauxAssistantMessage([fauxToolCall("role_spawn_with_fallback", { name: "helper", role: "commit", task: "x" })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Spawn a helper at commit.", context)).status, "done");
	const events = readFileSync(dirs.PI_ROAM_ROLES_USAGE, "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line) as Record<string, unknown>);
	const spawned = events.find((event) => event.role === "commit");
	assert.equal(spawned?.via, "spawn");
	assert.equal(spawned?.session, String(h.session));
	assert.equal(typeof spawned?.conversation, "string");
});
