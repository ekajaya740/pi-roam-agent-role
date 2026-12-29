// The role catalog: files are canonical, both layers are read on every change, and the resolved catalog is written for
// consumers that must not import this plugin (the persistent plugin reads the artifact as a file contract).
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import { type Finding, parseFrontmatter, type Role, toRole } from "./format.ts";

export type Catalog = {
	readonly format: 1;
	readonly generatedAt: string;
	readonly roles: readonly CatalogRole[];
	readonly findings: readonly Finding[];
};

export type CatalogRole = Role & { readonly enabled: boolean };

const HOME = homedir();

/** Where the plugin keeps its files; tests set the env variables. */
export const paths = {
	root: process.env.PI_ROAM_ROLES_DIR ?? join(HOME, ".config", "pi", "roles"),
	settings: process.env.PI_ROAM_ROLES_SETTINGS ?? join(HOME, ".config", "pi", "roles.json"),
	catalog: process.env.PI_ROAM_ROLES_CATALOG ?? join(HOME, ".config", "pi", "roles.catalog.json"),
	skill:
		process.env.PI_ROAM_ROLES_SKILL ?? join(HOME, ".config", "pi", "skills", "pi-roam-roles", "roles", "SKILL.md"),
};

/** Copies the bundled roles into the managed layer. */
/** The bundled roles shipped with the plugin; tests point it at a folder. */
function bundledSource(): string {
	return process.env.PI_ROAM_ROLES_BUNDLED ?? pluginFile("roles");
}

export function installBundled(): void {
	const source = bundledSource();
	if (!existsSync(source)) return;
	const target = join(paths.root, "bundled");
	mkdirSync(target, { recursive: true });
	for (const entry of readdirSync(source)) {
		if (!entry.endsWith(".md")) continue;
		writeFileSync(join(target, entry), readFileSync(join(source, entry)));
	}
}

/** The disabled names from `roles.json`, or none when the file is absent or unreadable. */
export function disabledNames(): string[] {
	if (!existsSync(paths.settings)) return [];
	try {
		const parsed = JSON.parse(readFileSync(paths.settings, "utf8")) as { disabled?: unknown };
		return Array.isArray(parsed.disabled)
			? parsed.disabled.filter((name): name is string => typeof name === "string")
			: [];
	} catch {
		return [];
	}
}

/** Writes the disabled names atomically. */
export function writeDisabled(names: readonly string[]): void {
	mkdirSync(dirname(paths.settings), { recursive: true });
	atomicWrite(paths.settings, `${JSON.stringify({ disabled: [...new Set(names)].sort() }, null, "\t")}\n`);
}

/** Reads one layer, reporting unreadable files instead of throwing. */
function layer(
	directory: string,
	source: "user" | "bundled",
): {
	roles: Role[];
	findings: Finding[];
} {
	const roles: Role[] = [];
	const findings: Finding[] = [];
	if (!existsSync(directory)) return { roles, findings };
	for (const entry of readdirSync(directory).sort()) {
		if (!entry.endsWith(".md")) continue;
		const path = join(directory, entry);
		let text: string;
		try {
			text = readFileSync(path, "utf8");
		} catch (error) {
			findings.push({ file: path, level: "error", message: `unreadable: ${String(error)}` });
			continue;
		}
		const parsed = parseFrontmatter(text);
		if ("error" in parsed) {
			findings.push({ file: path, level: "error", message: parsed.error });
			continue;
		}
		const result = toRole(parsed, path, source);
		if ("findings" in result) {
			findings.push(...result.findings);
			continue;
		}
		roles.push(result.role);
	}
	return { roles, findings };
}

/** The resolved catalog: user roles override bundled ones by name. */
export function readCatalog(): Catalog {
	installBundled();
	const bundled = layer(join(paths.root, "bundled"), "bundled");
	const user = layer(paths.root, "user");
	const findings = [...bundled.findings, ...user.findings];
	const byName = new Map<string, Role>();
	for (const role of bundled.roles) byName.set(role.name, role);
	for (const role of user.roles) {
		if (byName.has(role.name) && byName.get(role.name)?.source === "user") {
			findings.push({ file: role.path, level: "error", message: `duplicate role name: ${role.name}` });
			continue;
		}
		byName.set(role.name, role);
	}
	const disabled = new Set(disabledNames());
	const roles = [...byName.values()]
		.sort((left, right) => left.name.localeCompare(right.name))
		.map((role) => ({ ...role, enabled: !disabled.has(role.name) }));
	return { format: 1, generatedAt: new Date().toISOString(), roles, findings };
}

/** Writes the catalog artifact atomically. */
export function writeCatalog(catalog: Catalog): void {
	mkdirSync(dirname(paths.catalog), { recursive: true });
	atomicWrite(paths.catalog, `${JSON.stringify(catalog, null, "\t")}\n`);
}

/** The skill that tells an agent which roles exist and how to spawn one. */
export function skillText(catalog: Catalog): string {
	const roles = catalog.roles.filter((role) => role.enabled);
	const lines = roles.map((role) => {
		const details = [
			role.tools === undefined ? "tools: full access" : `tools: ${role.tools.join(", ")}`,
			role.model === undefined ? undefined : `model: ${role.model}`,
			role.thinkingLevel === undefined ? undefined : `thinking: ${role.thinkingLevel}`,
		].filter((item): item is string => item !== undefined);
		return `- **${role.name}** — ${role.description} (${details.join("; ")})\n  File: \`${role.path}\``;
	});
	return `---
name: pi-roam-roles
description: Role presets for Pi Roam subagents, with the tool allowlist and prompt each one uses.
---

# Roles

Roles are Markdown presets. Read a role's file, then spawn it with the native subagent tool, passing the role body
followed by the task as \`task\`. The role's tools are its hard boundary; omit them and the subagent has full access.

Prefer a matching role before doing the work yourself.

${roles.length === 0 ? "No roles are enabled." : lines.join("\n")}

If a role you want is missing, ask the person to enable it on the Roles page.
`;
}

/** Removes a stale index at the parent folder, which would hide the roles skill from Pi's discovery. */
export function removeStaleSkill(): void {
	const stale = join(dirname(dirname(paths.skill)), "SKILL.md");
	if (existsSync(stale)) rmSync(stale, { force: true });
}

/** Writes the roles skill atomically. */
export function writeSkill(catalog: Catalog): void {
	mkdirSync(dirname(paths.skill), { recursive: true });
	atomicWrite(paths.skill, skillText(catalog));
}

/** Writes a whole file through a temporary name in its folder. */
export function atomicWrite(path: string, text: string): void {
	const temporary = `${path}.${process.pid}.tmp`;
	writeFileSync(temporary, text);
	renameSync(temporary, path);
}

/** Refreshes the artifact and the skill from the files. */
export function refresh(): Catalog {
	const catalog = readCatalog();
	writeCatalog(catalog);
	writeSkill(catalog);
	removeStaleSkill();
	return catalog;
}

/** A role file's mtime, or zero when it is gone. */
export function modifiedAt(path: string): number {
	try {
		return statSync(path).mtimeMs;
	} catch {
		return 0;
	}
}
