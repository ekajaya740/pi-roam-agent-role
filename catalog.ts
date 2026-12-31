// The role catalog: files are canonical, both layers are read on every change, and the resolved catalog is written for
// consumers that must not import this plugin (the persistent plugin reads the artifact as a file contract).
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import { type Finding, parseFrontmatter, type Role, toRole } from "./format.ts";
import { parseUsage, summarize, type UsageEvent, type UsageSummary, usageLine } from "./stats.ts";

export type Catalog = {
	readonly format: 1;
	readonly generatedAt: string;
	readonly roles: readonly CatalogRole[];
	readonly findings: readonly Finding[];
};

export type CatalogRole = Role & {
	readonly enabled: boolean;
	/** The model to retry with if the role's own model is unavailable, resolved from `retry.fallbackChains`. */
	readonly fallbackModel?: string;
};

/** `roles.json`'s retry block, shaped like omp's `retry.modelFallback` and `retry.fallbackChains`. */
export type RetrySettings = {
	readonly modelFallback?: boolean;
	readonly fallbackChains?: Readonly<Record<string, readonly string[]>>;
};

const HOME = homedir();

/** Where the plugin keeps its files; tests set the env variables. */
export const paths = {
	root: process.env.PI_ROAM_ROLES_DIR ?? join(HOME, ".config", "pi", "roles"),
	settings: process.env.PI_ROAM_ROLES_SETTINGS ?? join(HOME, ".config", "pi", "roles.json"),
	catalog: process.env.PI_ROAM_ROLES_CATALOG ?? join(HOME, ".config", "pi", "roles.catalog.json"),
	usage: process.env.PI_ROAM_ROLES_USAGE ?? join(HOME, ".config", "pi", "roles.usage.jsonl"),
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
	const shipped = new Set(readdirSync(source).filter((entry) => entry.endsWith(".md")));
	for (const entry of readdirSync(target)) {
		if (entry.endsWith(".md") && !shipped.has(entry)) rmSync(join(target, entry), { force: true });
	}
	for (const entry of shipped) {
		const content = readFileSync(join(source, entry));
		const copy = join(target, entry);
		// Only write a changed file: rewriting an unchanged one touches its mtime and wakes the folder watcher,
		// which refreshes and would rewrite again.
		if (!existsSync(copy) || !readFileSync(copy).equals(content)) writeFileSync(copy, content);
	}
}

/** `roles.json` as read; an absent or malformed file is an empty object. */
function readSettings(): Record<string, unknown> {
	if (!existsSync(paths.settings)) return {};
	try {
		const parsed = JSON.parse(readFileSync(paths.settings, "utf8")) as unknown;
		return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

/** The disabled names from `roles.json`, or none when the file is absent or unreadable. */
export function disabledNames(): string[] {
	const parsed = readSettings();
	return Array.isArray(parsed.disabled)
		? parsed.disabled.filter((name): name is string => typeof name === "string")
		: [];
}

/** Writes the disabled names atomically, keeping every other setting. */
export function writeDisabled(names: readonly string[]): void {
	const settings = readSettings();
	settings.disabled = [...new Set(names)].sort();
	mkdirSync(dirname(paths.settings), { recursive: true });
	atomicWrite(paths.settings, `${JSON.stringify(settings, null, "\t")}\n`);
}

/** The retry block, with findings for a malformed one. */
function retrySettings(settings: Record<string, unknown>, findings: Finding[]): RetrySettings {
	const raw = settings.retry;
	if (raw === undefined) return {};
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
		findings.push({ file: paths.settings, level: "error", message: "retry must be an object" });
		return {};
	}
	const retry = raw as Record<string, unknown>;
	if (retry.modelFallback !== undefined && typeof retry.modelFallback !== "boolean")
		findings.push({ file: paths.settings, level: "error", message: "retry.modelFallback must be a boolean" });
	const fallbackChains: Record<string, string[]> = {};
	if (retry.fallbackChains !== undefined) {
		if (
			typeof retry.fallbackChains !== "object" ||
			retry.fallbackChains === null ||
			Array.isArray(retry.fallbackChains)
		) {
			findings.push({ file: paths.settings, level: "error", message: "retry.fallbackChains must be an object" });
		} else {
			for (const [key, chain] of Object.entries(retry.fallbackChains)) {
				if (
					key.trim() === "" ||
					!Array.isArray(chain) ||
					chain.some((model) => typeof model !== "string" || !model.includes("/"))
				) {
					findings.push({
						file: paths.settings,
						level: "error",
						message: `retry.fallbackChains.${key} must be a list of provider/model or provider/* selectors`,
					});
					continue;
				}
				fallbackChains[key] = chain;
			}
		}
	}
	return {
		modelFallback: typeof retry.modelFallback === "boolean" ? retry.modelFallback : undefined,
		fallbackChains,
	};
}

/** The matched chain for a role: its name first, then its model's provider wildcard. */
function chainFor(retry: RetrySettings, role: Role): readonly string[] | undefined {
	const chains = retry.fallbackChains;
	if (chains === undefined || role.model === undefined) return undefined;
	const exact = chains[role.name];
	if (Array.isArray(exact)) return exact;
	const provider = role.model.split("/", 1)[0];
	const wildcard = provider === undefined ? undefined : chains[`${provider}/*`];
	return Array.isArray(wildcard) ? wildcard : undefined;
}

/** The first usable fallback for a role, with a destination `provider/*` keeping the role's model id. */
export function fallbackFor(retry: RetrySettings, role: Role): string | undefined {
	if (retry.modelFallback !== true || role.model === undefined) return undefined;
	const modelId = role.model.slice(role.model.indexOf("/") + 1);
	for (const candidate of chainFor(retry, role) ?? []) {
		const target = candidate.slice(0, candidate.indexOf("/"));
		const resolved = candidate.endsWith("/*") ? `${target}/${modelId}` : candidate;
		if (resolved !== role.model) return resolved;
	}
	return undefined;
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

/** omp's role order: chat roles, then the specialized kinds. */
const ROLE_ORDER = [
	"default",
	"smol",
	"slow",
	"vision",
	"plan",
	"commit",
	"tiny",
	"memory",
	"task",
	"advisor",
	"widget",
	"image",
	"web",
	"speech",
	"dictation",
	"judge",
];

function roleOrder(name: string): number {
	const index = ROLE_ORDER.indexOf(name);
	return index === -1 ? ROLE_ORDER.length : index;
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
	const settings = readSettings();
	const retry = retrySettings(settings, findings);
	const disabled = new Set(disabledNames());
	const roles = [...byName.values()]
		.sort((left, right) => roleOrder(left.name) - roleOrder(right.name) || left.name.localeCompare(right.name))
		.map((role) => {
			const fallbackModel = fallbackFor(retry, role);
			return {
				...role,
				enabled: !disabled.has(role.name),
				...(fallbackModel === undefined ? {} : { fallbackModel }),
			};
		});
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
			role.tools === undefined ? undefined : `tools: ${role.tools.join(", ")}`,
			role.model === undefined ? undefined : `model: ${role.model}`,
			role.fallbackModel === undefined ? undefined : `fallback: ${role.fallbackModel}`,
			role.thinkingLevel === undefined ? undefined : `thinking: ${role.thinkingLevel}`,
		].filter((item): item is string => item !== undefined);
		return `- **${role.name}** — ${role.description} (${details.join("; ")})\n  File: \`${role.path}\``;
	});
	return `---
name: pi-roam-roles
description: omp-style model roles for Pi Roam: routing slots for chat, subagents and specialized kinds.
---

# Model roles

These are omp's model roles: named routing slots, not personas. A role names the model and thinking level work uses.
Chat roles route interactive turns, utilities and subagents; kind roles route image, search, speech, dictation and
judgment models.

Spawn a subagent at a role's route with \`role_spawn_with_fallback\`, passing \`role\` (its name) and the task: it
reads the role's model, fallback model and thinking level from these files, and retries once automatically when Pi
refuses the primary model. Ask \`role_for_task({ task })\` which role a task uses (for example "commit message",
"subagent", "title") and whether that role's model is offered in this session. Call the native subagent spawn when the
role has no model; the subagent then inherits the caller's.

${roles.length === 0 ? "No roles are enabled." : lines.join("\n")}

If a role you want is missing, ask the person to enable it on the Role stats page.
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

/** Every recorded role use, oldest first; an absent file is none. */
export function readUsage(): UsageEvent[] {
	if (!existsSync(paths.usage)) return [];
	try {
		return parseUsage(readFileSync(paths.usage, "utf8"));
	} catch {
		return [];
	}
}

/** Records one role use, appended to the usage file; answers the event as written. */
export function recordUsage(use: {
	readonly role: string | null;
	readonly via: string;
	readonly model?: string;
	readonly session?: string;
	readonly conversation?: string;
}): UsageEvent {
	const event: UsageEvent = {
		at: new Date().toISOString(),
		role: use.role,
		via: use.via,
		...(use.model === undefined ? {} : { model: use.model }),
		...(use.session === undefined ? {} : { session: use.session }),
		...(use.conversation === undefined ? {} : { conversation: use.conversation }),
	};
	mkdirSync(dirname(paths.usage), { recursive: true });
	appendFileSync(paths.usage, usageLine(event));
	return event;
}

/** The uses per role: every role in the catalog, unused ones with 0, busiest first. */
export function usageSummary(): UsageSummary {
	return summarize(
		readUsage(),
		readCatalog().roles.map((role) => role.name),
	);
}

/** Empties the usage file. */
export function clearUsage(): void {
	if (existsSync(paths.usage)) rmSync(paths.usage, { force: true });
}

/** A role file's mtime, or zero when it is gone. */
export function modifiedAt(path: string): number {
	try {
		return statSync(path).mtimeMs;
	} catch {
		return 0;
	}
}
/** A role's name as its file names it: a kebab-case slug. */
const ROLE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const THINKING_LEVELS = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max", "auto"]);

/** Checks the model and thinking level before they reach a role file: null clears, undefined leaves. */
function routeErrors(model: string | null, thinkingLevel: string | null | undefined): string | undefined {
	if (model !== null && (model.trim() === "" || !model.includes("/")))
		return "model must be provider/model, or null for auto";
	if (thinkingLevel !== undefined && thinkingLevel !== null && !THINKING_LEVELS.has(thinkingLevel))
		return "thinkingLevel must be off, minimal, low, medium, high, xhigh, max or auto";
	return undefined;
}

/**
 * Sets (or clears, with null) fields of role `name`'s frontmatter in the user layer, `roles/<name>.md`. A role only
 * the bundled layer has is copied there first — a user role overrides a bundled role of the same name — and the
 * frontmatter is edited in place, so the rest of the file (comments, other fields, the body) stays as written.
 */
export function writeRoleModel(
	name: string,
	model: string | null,
	thinkingLevel?: string | null,
): { readonly ok: true; readonly path: string } | { readonly ok: false; readonly error: string } {
	if (!ROLE_NAME.test(name)) return { ok: false, error: "name must be a kebab-case slug" };
	const invalid = routeErrors(model, thinkingLevel);
	if (invalid !== undefined) return { ok: false, error: invalid };
	const userPath = join(paths.root, `${name}.md`);
	const bundledPath = join(paths.root, "bundled", `${name}.md`);
	const source = existsSync(userPath) ? userPath : existsSync(bundledPath) ? bundledPath : undefined;
	if (source === undefined) return { ok: false, error: `no role named ${name}` };
	const fields: [string, string | null][] = [["model", model]];
	if (thinkingLevel !== undefined) fields.push(["thinkingLevel", thinkingLevel]);
	const edited = editFrontmatter(readFileSync(source, "utf8"), fields);
	if (edited === undefined) return { ok: false, error: `${name}.md has no frontmatter` };
	mkdirSync(paths.root, { recursive: true });
	atomicWrite(userPath, edited);
	return { ok: true, path: userPath };
}

/**
 * Makes a new user role in `roles/<name>.md`: a chat role with a description and, optionally, its model and thinking
 * level. Refuses a name a role already uses (edit that one instead).
 */
export function createRole(input: {
	readonly name: string;
	readonly description: string;
	readonly model: string | null;
	readonly thinkingLevel?: string | null;
}): { readonly ok: true; readonly path: string } | { readonly ok: false; readonly error: string } {
	const name = input.name.trim().toLowerCase();
	if (!ROLE_NAME.test(name)) return { ok: false, error: "name must be a kebab-case slug" };
	const description = input.description.trim();
	if (description === "") return { ok: false, error: "description is required" };
	const invalid = routeErrors(input.model, input.thinkingLevel);
	if (invalid !== undefined) return { ok: false, error: invalid };
	const userPath = join(paths.root, `${name}.md`);
	const bundledPath = join(paths.root, "bundled", `${name}.md`);
	if (existsSync(userPath) || existsSync(bundledPath))
		return { ok: false, error: `role ${name} already exists; edit it instead` };
	const lines = ["---", "format: 1", "kind: chat", `name: ${name}`, `description: ${description}`];
	if (input.model !== null) lines.push(`model: ${input.model.trim()}`);
	if (input.thinkingLevel !== undefined && input.thinkingLevel !== null)
		lines.push(`thinkingLevel: ${input.thinkingLevel}`);
	lines.push("---", "");
	mkdirSync(paths.root, { recursive: true });
	atomicWrite(userPath, lines.join("\n"));
	return { ok: true, path: userPath };
}

/**
 * `text` with each field of `fields` set (`null`: removed) in its frontmatter block, the rest as written; undefined
 * when the text has no frontmatter. The values are plain scalars (a model `provider/model`, a thinking level).
 */
export function editFrontmatter(
	text: string,
	fields: readonly (readonly [string, string | null])[],
): string | undefined {
	const normalized = text.replaceAll("\r\n", "\n");
	if (!normalized.startsWith("---\n")) return undefined;
	const end = normalized.indexOf("\n---", 4);
	if (end === -1) return undefined;
	const lines = normalized.slice(4, end).split("\n");
	for (const [key, value] of fields) {
		const at = lines.findIndex((line) => new RegExp(`^${key}\\s*:`).test(line));
		if (value === null) {
			if (at >= 0) lines.splice(at, 1);
			continue;
		}
		const line = `${key}: ${value}`;
		if (at >= 0) lines[at] = line;
		else lines.push(line);
	}
	return `---\n${lines.join("\n")}\n---${normalized.slice(end + 4)}`;
}
