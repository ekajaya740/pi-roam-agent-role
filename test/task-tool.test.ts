import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ModelsLike } from "../route.ts";

const root = mkdtempSync(join(tmpdir(), "pi-roles-tool-"));
const dirs = {
	PI_ROAM_ROLES_DIR: join(root, "roles"),
	PI_ROAM_ROLES_SETTINGS: join(root, "roles.json"),
	PI_ROAM_ROLES_CATALOG: join(root, "roles.catalog.json"),
	PI_ROAM_ROLES_USAGE: join(root, "roles.usage.jsonl"),
	PI_ROAM_ROLES_SKILL: join(root, "skills", "pi-roam-roles", "roles", "SKILL.md"),
	PI_ROAM_ROLES_BUNDLED: join(import.meta.dirname, "..", "roles"),
};
Object.assign(process.env, dirs);
mkdirSync(dirs.PI_ROAM_ROLES_DIR, { recursive: true });

const catalogModule = await import("../catalog.ts");
const tool = await import("../role-tool.ts");
const spawn = await import("../spawn-tool.ts");

after(() => rmSync(root, { recursive: true, force: true }));

const PROVIDER = "acme-uuid";

/** The session's providers: acme (id `acme-uuid`) offers one chat model, one image model and one classifier. */
const models: ModelsLike = {
	getProvider: (id) => (id === PROVIDER ? { id: PROVIDER } : undefined),
	getProviders: () => [{ id: PROVIDER, name: "acme" }],
	getModels: () => [
		{ id: "deepseek-v4", provider: PROVIDER },
		{ id: "pic-model", provider: PROVIDER },
		{ id: "judge-model", provider: PROVIDER },
	],
	getModel: (provider, id) => (provider === PROVIDER && id === "deepseek-v4" ? { id } : undefined),
	getModelOfType: (type, provider, id) => {
		if (provider !== PROVIDER) return undefined;
		if (type === "image" && id === "pic-model") return { id };
		if (type === "classifier" && id === "judge-model") return { id };
		return undefined;
	},
};

function record(value: unknown): Record<string, unknown> {
	return value as Record<string, unknown>;
}

function writeRole(name: string, text: string): void {
	writeFileSync(join(dirs.PI_ROAM_ROLES_DIR, `${name}.md`), text);
}

writeRole(
	"commit",
	"---\nformat: 1\nname: commit\ndescription: Commit-message generation.\nmodel: acme/deepseek-v4\nthinkingLevel: low\n---\n",
);
writeRole(
	"image",
	"---\nformat: 1\nkind: kind\nname: image\ndescription: Image generation models.\nmodel: acme/pic-model\n---\n",
);
writeRole(
	"judge",
	"---\nformat: 1\nkind: kind\nname: judge\ndescription: Fast yes/no judgment for find, tool interceptor rules and eval judge.\nmodel: acme/judge-model\n---\n",
);

test("a task answers its role, its model and whether this session offers that model", () => {
	const catalog = catalogModule.readCatalog();
	const answer = record(tool.taskAnswer(catalog, "commit message", models, undefined));
	assert.equal(answer.role, "commit");
	assert.equal(answer.match, "description");
	assert.equal(answer.model, "acme/deepseek-v4");
	assert.equal(answer.thinking, "low");
	const route = record(answer.route);
	assert.equal(route.provider, PROVIDER);
	assert.equal(route.model, "deepseek-v4");
	assert.equal(route.thinking, "low");
	assert.equal(route.available, true);
});

test("a role whose model is not offered here answers available false with a note", () => {
	const catalog = catalogModule.readCatalog();
	const answer = record(tool.taskAnswer(catalog, "title", models, undefined));
	assert.equal(answer.role, "tiny");
	const route = record(answer.route);
	assert.equal(route.available, false);
	assert.match(String(route.note), /not offered by this session's providers/);
});

test("kind roles check their own model type and roles without one stay unchecked", () => {
	const catalog = catalogModule.readCatalog();
	const image = record(tool.taskAnswer(catalog, "image generation", models, undefined));
	const imageRoute = record(image.route);
	assert.equal(image.role, "image");
	assert.equal(imageRoute.model, "pic-model");
	assert.equal(imageRoute.available, true);
	const judge = record(tool.taskAnswer(catalog, "judge", models, undefined));
	assert.equal(record(judge.route).available, true);
	const web = record(tool.taskAnswer(catalog, "web search", models, undefined));
	assert.equal(web.role, "web");
	assert.equal(record(web.route).available, "unchecked");
});

test("the calling conversation's model answers every role it matches", () => {
	const catalog = catalogModule.readCatalog();
	const using = tool.rolesUsing(catalog.roles, models, {
		provider: PROVIDER,
		model: "deepseek-v4",
		thinking: "low",
	});
	assert.deepEqual(using, ["commit"]);
	const answer = record(
		tool.taskAnswer(catalog, "commit", models, {
			provider: PROVIDER,
			model: "deepseek-v4",
			thinking: "low",
		}),
	);
	const current = record(answer.current);
	assert.deepEqual(current.roles, ["commit"]);
});

test("a disabled role is reported as disabled, and the spawn wrapper refuses it", () => {
	writeFileSync(dirs.PI_ROAM_ROLES_SETTINGS, JSON.stringify({ disabled: ["commit"] }));
	try {
		const catalog = catalogModule.readCatalog();
		const answer = record(tool.taskAnswer(catalog, "commit", models, undefined));
		assert.equal(answer.role, "commit");
		assert.equal(answer.enabled, false);
		assert.match(String(answer.note), /disabled on the Role stats page/);
		const refusedRole = spawn.roleRoute("commit", catalog);
		assert.ok("error" in refusedRole);
		assert.match(refusedRole.error, /disabled on the Role stats page/);
	} finally {
		writeFileSync(dirs.PI_ROAM_ROLES_SETTINGS, JSON.stringify({}));
	}
});

test("a tie lists its candidates and an unknown task lists the roles", () => {
	const catalog = catalogModule.readCatalog();
	const tie = record(tool.taskAnswer(catalog, "review", models, undefined));
	assert.equal(tie.match, "ambiguous");
	assert.deepEqual(
		(tie.candidates as { role: string }[]).map((candidate) => candidate.role),
		["slow", "advisor"],
	);
	const none = record(tool.taskAnswer(catalog, "zzz qqq", models, undefined));
	assert.equal(none.match, "none");
	assert.equal((none.roles as unknown[]).length, 16);
});

test("listing answers every role's route", () => {
	const catalog = catalogModule.readCatalog();
	const answer = record(
		tool.listAnswer(catalog, models, {
			provider: PROVIDER,
			model: "deepseek-v4",
			thinking: "low",
		}),
	);
	const listed = answer.roles as Record<string, unknown>[];
	assert.equal(listed.length, 16);
	const commit = listed.find((role) => role.role === "commit");
	assert.equal(record(commit?.route).available, true);
	assert.deepEqual(record(answer.current).roles, ["commit"]);
});

test("the spawn wrapper reads a role's model, thinking level and fallback from the catalog", () => {
	writeFileSync(
		dirs.PI_ROAM_ROLES_SETTINGS,
		JSON.stringify({
			retry: { modelFallback: true, fallbackChains: { "acme/*": ["other/other-model"] } },
		}),
	);
	try {
		const catalog = catalogModule.readCatalog();
		const route = spawn.roleRoute("commit", catalog);
		assert.ok("route" in route);
		assert.deepEqual(route.route, {
			name: "commit",
			model: "acme/deepseek-v4",
			fallbackModel: "other/other-model",
			thinkingLevel: "low",
		});
		const missing = spawn.roleRoute("nope", catalog);
		assert.ok("error" in missing);
		assert.match(missing.error, /no role named nope/);
		const answer = record(tool.taskAnswer(catalog, "commit", models, undefined));
		assert.equal(answer.fallbackModel, "other/other-model");
		assert.equal(record(answer.fallback).available, false);
	} finally {
		writeFileSync(dirs.PI_ROAM_ROLES_SETTINGS, JSON.stringify({}));
	}
});

test("installing the bundled roles does not rewrite an unchanged file", () => {
	catalogModule.installBundled();
	const copy = join(dirs.PI_ROAM_ROLES_DIR, "bundled", "default.md");
	const past = new Date(Date.now() - 60_000);
	utimesSync(copy, past, past);
	const before = statSync(copy).mtimeMs;
	catalogModule.installBundled();
	assert.equal(statSync(copy).mtimeMs, before);
});

test("a recorded use is appended and summarized per role; clearing empties it", () => {
	catalogModule.clearUsage();
	catalogModule.recordUsage({ role: "smol", via: "picker", session: "session-a", conversation: "main" });
	catalogModule.recordUsage({ role: "smol", via: "spawn", session: "session-a" });
	catalogModule.recordUsage({ role: null, model: "acme/deepseek-v4", via: "model" });
	const summary = catalogModule.usageSummary();
	assert.equal(summary.total, 3);
	const smol = summary.roles.find((row) => row.role === "smol");
	assert.equal(smol?.uses, 2);
	assert.equal(smol?.sessions, 1);
	assert.deepEqual(smol?.byVia, { picker: 1, spawn: 1 });
	assert.equal(summary.roles.find((row) => row.role === "acme/deepseek-v4")?.uses, 1);
	assert.equal(summary.roles.find((row) => row.role === "plan")?.uses, 0);
	const session = summary.sessions.find((row) => row.session === "session-a");
	assert.equal(session?.total, 2);
	assert.deepEqual(
		session?.roles.map((row) => [row.role, row.uses]),
		[["smol", 2]],
	);
	assert.equal(summary.sessions.find((row) => row.session === null)?.total, 1);
	catalogModule.clearUsage();
	assert.equal(catalogModule.usageSummary().total, 0);
});
