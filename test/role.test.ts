import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseFrontmatter, toRole } from "../format.ts";

function parsed(text: string) {
	const result = parseFrontmatter(text);
	assert.ok(!("error" in result), "error" in result ? result.error : "");
	return result;
}

test("a role file maps to a role with its body", () => {
	const result = toRole(
		parsed(`---
format: 1
name: reviewer
description: Reviews code.
tools: [read, grep]
model: provider/model
thinkingLevel: medium
---
Review it.
`),
		"/tmp/roles/reviewer.md",
		"user",
	);
	assert.ok("role" in result);
	assert.equal(result.role.name, "reviewer");
	assert.deepEqual(result.role.tools, ["read", "grep"]);
	assert.equal(result.role.model, "provider/model");
	assert.equal(result.role.instructions, "Review it.");
	assert.equal(result.role.kind, "chat");
});

test("unsupported omp fields and unknown fields are errors", () => {
	const result = toRole(
		parsed(`---
format: 1
name: scout
description: Scout.
spawns: "*"
autoloadSkills: [x]
---
Body.
`),
		"/tmp/scout.md",
		"user",
	);
	assert.ok("findings" in result);
	const messages = result.findings.map((finding) => finding.message).join("\n");
	assert.match(messages, /unsupported omp field: spawns/);
	assert.match(messages, /unsupported omp field: autoloadSkills/);
});

test("a missing description keeps the role out and a body is optional", () => {
	const result = toRole(parsed(`---\nformat: 1\nname: x\n---\n`), "/tmp/x.md", "user");
	assert.ok("findings" in result);
	assert.deepEqual(
		result.findings.map((finding) => finding.message),
		["description is required"],
	);
	const routable = toRole(parsed(`---\nformat: 1\nname: default\ndescription: Route.\n---\n`), "/tmp/d.md", "user");
	assert.ok("role" in routable);
	assert.equal(routable.role.instructions, "");
});

test("the catalog layers user over bundled and honors the disabled list", async () => {
	const root = mkdtempSync(join(tmpdir(), "pi-roles-"));
	try {
		const dirs = {
			PI_ROAM_ROLES_DIR: join(root, "roles"),
			PI_ROAM_ROLES_SETTINGS: join(root, "roles.json"),
			PI_ROAM_ROLES_CATALOG: join(root, "roles.catalog.json"),
			PI_ROAM_ROLES_SKILL: join(root, "skills", "pi-roam-roles", "roles", "SKILL.md"),
			PI_ROAM_ROLES_BUNDLED: join(import.meta.dirname, "..", "roles"),
		};
		Object.assign(process.env, dirs);
		mkdirSync(join(dirs.PI_ROAM_ROLES_DIR, "bundled"), { recursive: true });
		writeFileSync(
			join(dirs.PI_ROAM_ROLES_DIR, "bundled", "reviewer.md"),
			"---\nformat: 1\nname: reviewer\ndescription: Bundled.\n---\nBundled body.\n",
		);
		writeFileSync(
			join(dirs.PI_ROAM_ROLES_DIR, "reviewer.md"),
			"---\nformat: 1\nname: reviewer\ndescription: User.\nmodel: console-ollama-cloud/deepseek\n---\nUser body.\n",
		);
		writeFileSync(
			dirs.PI_ROAM_ROLES_SETTINGS,
			JSON.stringify({
				disabled: ["reviewer"],
				retry: {
					modelFallback: true,
					fallbackChains: {
						"console-ollama-cloud/*": ["console-ollama-cloud/deepseek", "opencode/*"],
					},
				},
			}),
		);
		const catalog = await import("../catalog.ts");
		const resolved = catalog.readCatalog();
		assert.equal(resolved.roles.length, 17);
		const reviewer = resolved.roles.find((role) => role.name === "reviewer");
		assert.equal(reviewer?.description, "User.");
		assert.equal(reviewer?.enabled, false);
		assert.equal(reviewer?.fallbackModel, "opencode/deepseek");
		assert.equal(resolved.roles.filter((role) => role.name === "reviewer").length, 1);
		catalog.refresh();
		const artifact = JSON.parse(readFileSync(dirs.PI_ROAM_ROLES_CATALOG, "utf8")) as {
			format: number;
			roles: { name: string; enabled: boolean; instructions: string }[];
		};
		assert.equal(artifact.format, 1);
		const artifactReviewer = artifact.roles.find((role) => role.name === "reviewer");
		assert.equal(artifactReviewer?.enabled, false);
		assert.equal(artifactReviewer?.instructions, "User body.");
		writeFileSync(
			dirs.PI_ROAM_ROLES_SETTINGS,
			JSON.stringify({ retry: { modelFallback: true, fallbackChains: { "console-ollama-cloud/*": [1] } } }),
		);
		const broken = catalog.readCatalog();
		assert.equal(broken.roles.length, 17);
		assert.equal(broken.roles.find((role) => role.name === "reviewer")?.fallbackModel, undefined);
		assert.ok(
			broken.findings.some(
				(finding) => finding.file === dirs.PI_ROAM_ROLES_SETTINGS && finding.message.includes("fallbackChains"),
			),
		);
		catalog.writeDisabled(["explorer"]);
		const settings = JSON.parse(readFileSync(dirs.PI_ROAM_ROLES_SETTINGS, "utf8")) as {
			retry?: { modelFallback?: boolean };
		};
		assert.equal(settings.retry?.modelFallback, true);
		const skill = readFileSync(dirs.PI_ROAM_ROLES_SKILL, "utf8");
		assert.match(skill, /name: pi-roam-roles/);
		assert.doesNotMatch(skill, /- \*\*reviewer\*\*/);

		// Authoring: a new custom role and editing a model are written as files the roster reads back.
		const created = catalog.createRole({
			name: "hacker",
			description: "Offensive security specialist.",
			model: "acme/abliterated",
			thinkingLevel: "high",
		});
		assert.equal(created.ok, true);
		assert.ok(readFileSync(join(dirs.PI_ROAM_ROLES_DIR, "hacker.md"), "utf8").includes("model: acme/abliterated"));
		assert.equal(catalog.createRole({ name: "hacker", description: "Again.", model: null }).ok, false);
		assert.equal(catalog.createRole({ name: "Bad Name", description: "x", model: null }).ok, false);
		assert.equal(catalog.createRole({ name: "empty", description: " ", model: null }).ok, false);
		assert.equal(catalog.writeRoleModel("hacker", "not-a-model").ok, false);
		assert.equal(catalog.writeRoleModel("hacker", "a/b", "bogus").ok, false);
		assert.equal(catalog.writeRoleModel("missing-role", "a/b").ok, false);
		assert.equal(catalog.writeRoleModel("hacker", "acme/other", "medium").ok, true);
		assert.equal(catalog.writeRoleModel("hacker", null, null).ok, true);
		// A role only the bundled layer has is copied to the user layer before its model is edited.
		writeFileSync(
			join(dirs.PI_ROAM_ROLES_DIR, "bundled", "scout.md"),
			"---\nformat: 1\nname: scout\ndescription: Bundled scout.\n---\nScout body.\n",
		);
		assert.equal(catalog.writeRoleModel("scout", "acme/scout", "low").ok, true);
		assert.ok(readFileSync(join(dirs.PI_ROAM_ROLES_DIR, "scout.md"), "utf8").includes("model: acme/scout"));
		catalog.refresh();
		const authored = catalog.readCatalog();
		assert.equal(authored.roles.find((role) => role.name === "hacker")?.model, undefined);
		assert.equal(
			authored.roles.find((role) => role.name === "hacker")?.description,
			"Offensive security specialist.",
		);
		assert.equal(authored.roles.find((role) => role.name === "scout")?.model, "acme/scout");
		assert.equal(authored.roles.find((role) => role.name === "scout")?.thinkingLevel, "low");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("a fallback chain matches the role name before its provider wildcard", async () => {
	const { fallbackFor } = await import("../catalog.ts");
	const role = {
		name: "reviewer",
		kind: "chat" as const,
		description: "Reviews.",
		annotation: undefined,
		auto: false,
		cycle: undefined,
		tools: undefined,
		model: "a/model",
		thinkingLevel: undefined,
		output: undefined,
		instructions: "Review.",
		path: "/tmp/reviewer.md",
		source: "user" as const,
	};
	assert.equal(
		fallbackFor({ modelFallback: true, fallbackChains: { "a/*": ["b/*"], reviewer: ["a/model", "c/other"] } }, role),
		"c/other",
	);
	assert.equal(fallbackFor({ modelFallback: false, fallbackChains: { "a/*": ["b/*"] } }, role), undefined);
	assert.equal(fallbackFor({ modelFallback: true, fallbackChains: {} }, role), undefined);
	assert.equal(fallbackFor({ modelFallback: true, fallbackChains: { "a/*": ["b/*"] } }, role), "b/model");
});

test("the bundled roles are omp's 16, with judge among the kinds", async () => {
	const { readdirSync } = await import("node:fs");
	const directory = join(import.meta.dirname, "..", "roles");
	const roles = readdirSync(directory)
		.filter((entry) => entry.endsWith(".md"))
		.map((entry) => {
			const result = toRole(parsed(readFileSync(join(directory, entry), "utf8")), join(directory, entry), "bundled");
			assert.ok("role" in result);
			return result.role;
		});
	assert.equal(roles.length, 16);
	assert.equal(roles.filter((role) => role.kind === "chat").length, 11);
	assert.equal(roles.filter((role) => role.kind === "kind").length, 5);
	assert.equal(roles.find((role) => role.name === "judge")?.kind, "kind");
	assert.ok(roles.every((role) => role.description !== ""));
});
