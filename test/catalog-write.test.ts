// Picking a model for a role: the user layer's file is edited in place (a bundled-only role is copied there first),
// the catalog refreshes, and clearing the model makes the role auto.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const root = mkdtempSync(join(tmpdir(), "pi-roles-"));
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
	join(dirs.PI_ROAM_ROLES_DIR, "bundled", "smol.md"),
	"---\nformat: 1\nkind: chat\nname: smol\ndescription: Fast.\ncycle: 2\nmodel: old/model\nthinkingLevel: low\n---\nBody stays.\n",
);
writeFileSync(
	join(dirs.PI_ROAM_ROLES_DIR, "slow.md"),
	"---\nformat: 1\nkind: chat\nname: slow\ndescription: Deep.\nmodel: old/model\n---\nSlow body.\n",
);
const catalog = await import("../catalog.ts");

test("a bundled-only role is copied into the user layer with the new model, the rest of the file kept", () => {
	const copied = catalog.writeRoleModel("smol", "acme/deepseek-v4");
	assert.equal(copied.ok, true);
	assert.equal(
		readFileSync(join(dirs.PI_ROAM_ROLES_DIR, "smol.md"), "utf8"),
		"---\nformat: 1\nkind: chat\nname: smol\ndescription: Fast.\ncycle: 2\nmodel: acme/deepseek-v4\nthinkingLevel: low\n---\nBody stays.\n",
	);
});

test("a user role is edited in place: model and thinking level set, null clears the model", () => {
	assert.equal(catalog.writeRoleModel("slow", "acme/other", "high").ok, true);
	assert.match(
		readFileSync(join(dirs.PI_ROAM_ROLES_DIR, "slow.md"), "utf8"),
		/model: acme\/other\nthinkingLevel: high\n---\nSlow body\.\n$/,
	);
	catalog.writeRoleModel("slow", null);
	assert.doesNotMatch(readFileSync(join(dirs.PI_ROAM_ROLES_DIR, "slow.md"), "utf8"), /^model:/m);
	catalog.refresh();
	const resolved = catalog.readCatalog();
	assert.equal(resolved.roles.find((role) => role.name === "smol")?.model, "acme/deepseek-v4");
	assert.equal(resolved.roles.find((role) => role.name === "slow")?.model, undefined);
});

test("unknown roles and bad names are refused", () => {
	assert.equal(catalog.writeRoleModel("nope", "acme/x").ok, false);
	assert.equal(catalog.writeRoleModel("../escape", "acme/x").ok, false);
});

test.after(() => rmSync(root, { recursive: true, force: true }));
