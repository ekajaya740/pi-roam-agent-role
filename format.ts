// One role file: omp-compatible frontmatter (format, name, description, tools, model, thinkingLevel, output) and the
// body as the prompt. Parsing is deliberately small: plain scalars, inline arrays, block arrays, and JSON for `output`.

export type Role = {
	readonly name: string;
	readonly kind: "chat" | "kind";
	readonly description: string;
	readonly annotation: string | undefined;
	readonly auto: boolean;
	readonly cycle: number | undefined;
	readonly tools: readonly string[] | undefined;
	readonly model: string | undefined;
	readonly thinkingLevel: string | undefined;
	readonly output: Readonly<Record<string, unknown>> | undefined;
	readonly instructions: string;
	readonly path: string;
	readonly source: "user" | "bundled";
};

export type Finding = {
	readonly file: string;
	readonly level: "error" | "warning";
	readonly message: string;
};

export type Parsed = {
	readonly data: Readonly<Record<string, unknown>>;
	readonly body: string;
};

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const THINKING = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max", "auto"]);
const KINDS = new Set(["chat", "kind"]);
const SUPPORTED = new Set([
	"format",
	"kind",
	"name",
	"description",
	"annotation",
	"auto",
	"cycle",
	"tools",
	"model",
	"thinkingLevel",
	"output",
]);
const OMP_ONLY = new Set(["spawns", "autoloadSkills", "read-summarize"]);

/** Splits one file into its frontmatter and body. */
export function parseFrontmatter(text: string): Parsed | { error: string } {
	const normalized = text.replaceAll("\r\n", "\n");
	if (!normalized.startsWith("---\n")) return { error: "missing frontmatter" };
	const end = normalized.indexOf("\n---", 4);
	if (end === -1) return { error: "frontmatter is not closed" };
	const head = normalized.slice(4, end);
	const body = normalized.slice(end + 4).replace(/^\n/u, "");
	const data: Record<string, unknown> = {};
	const lines = head.split("\n");
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index] ?? "";
		if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
		const match = /^([A-Za-z][\w-]*):(.*)$/u.exec(line);
		if (match === null) return { error: `unreadable frontmatter line: ${line}` };
		const key = match[1] ?? "";
		const rest = (match[2] ?? "").trim();
		if (rest !== "") {
			if (rest.startsWith("[")) {
				const value = parseFlowList(rest);
				if (value === undefined) return { error: `${key} is not a readable list` };
				data[key] = value;
			} else {
				const scalar = unquote(rest);
				data[key] =
					scalar === "true" ? true : scalar === "false" ? false : /^\d+$/u.test(scalar) ? Number(scalar) : scalar;
			}
			continue;
		}
		const block: string[] = [];
		let next = index + 1;
		while (next < lines.length) {
			const candidate = lines[next] ?? "";
			if (candidate.trim() === "") {
				block.push("");
				next += 1;
				continue;
			}
			if (/^[A-Za-z][\w-]*:/u.test(candidate)) break;
			block.push(candidate);
			next += 1;
		}
		index = next - 1;
		const trimmed = block.map((line) => line.trim()).filter((line) => line !== "");
		if (trimmed.every((line) => line.startsWith("- "))) {
			data[key] = trimmed.map((line) => unquote(line.slice(2).trim()));
		} else {
			const joined = block.join("\n").trim();
			try {
				data[key] = JSON.parse(joined) as unknown;
			} catch {
				return { error: `${key} must be a JSON object` };
			}
		}
	}
	return { data, body };
}

function unquote(value: string): string {
	if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
		return value.slice(1, -1).replaceAll('\\"', '"');
	}
	return value;
}

function parseFlowList(value: string): string[] | undefined {
	if (!value.endsWith("]")) return undefined;
	const inner = value.slice(1, -1).trim();
	if (inner === "") return [];
	const items: string[] = [];
	let current = "";
	let quote: string | undefined;
	for (const character of inner) {
		if (quote !== undefined) {
			current += character;
			if (character === quote) quote = undefined;
			continue;
		}
		if (character === '"' || character === "'") {
			quote = character;
			current += character;
			continue;
		}
		if (character === ",") {
			items.push(unquote(current.trim()));
			current = "";
			continue;
		}
		current += character;
	}
	if (quote !== undefined) return undefined;
	items.push(unquote(current.trim()));
	return items;
}

/** Validates one parsed file into a role, or the findings that keep it out. */
export function toRole(
	parsed: Parsed,
	path: string,
	source: "user" | "bundled",
): { role: Role } | { findings: Finding[] } {
	const findings: Finding[] = [];
	const fail = (message: string, level: "error" | "warning" = "error") =>
		findings.push({ file: path, level, message });
	const { data } = parsed;
	for (const key of Object.keys(data)) {
		if (OMP_ONLY.has(key)) fail(`unsupported omp field: ${key}`);
		else if (!SUPPORTED.has(key)) fail(`unknown field: ${key}`);
	}
	if (data.format !== 1 && data.format !== "1") fail("format must be 1");
	const name = data.name;
	if (typeof name !== "string" || !NAME.test(name)) fail("name must be a kebab-case slug");
	const description = data.description;
	if (typeof description !== "string" || description.trim() === "") fail("description is required");
	const annotation = data.annotation;
	if (annotation !== undefined && (typeof annotation !== "string" || annotation.trim() === ""))
		fail("annotation must be a non-empty string");
	const auto = data.auto ?? false;
	if (typeof auto !== "boolean") fail("auto must be a boolean");
	const cycle = data.cycle;
	if (cycle !== undefined && (typeof cycle !== "number" || !Number.isInteger(cycle) || cycle < 1))
		fail("cycle must be a positive integer");
	const kind = data.kind ?? "chat";
	if (typeof kind !== "string" || !KINDS.has(kind)) fail("kind must be chat or kind");
	const tools = data.tools;
	if (tools !== undefined) {
		if (!Array.isArray(tools) || tools.some((tool) => typeof tool !== "string" || tool === ""))
			fail("tools must be a list of names");
	}
	const model = data.model;
	if (model !== undefined && (typeof model !== "string" || !model.includes("/"))) fail("model must be provider/model");
	const thinkingLevel = data.thinkingLevel;
	if (thinkingLevel !== undefined && (typeof thinkingLevel !== "string" || !THINKING.has(thinkingLevel)))
		fail("thinkingLevel must be off, minimal, low, medium, high, xhigh, max or auto");
	const output = data.output;
	if (output !== undefined && (typeof output !== "object" || output === null || Array.isArray(output)))
		fail("output must be a JSON schema object");
	if (findings.some((finding) => finding.level === "error")) return { findings };
	if (Array.isArray(tools) && tools.length === 0) {
		fail("tools is empty; omit it for full access", "warning");
	}
	return {
		role: {
			name: name as string,
			kind: kind as "chat" | "kind",
			description: (description as string).trim(),
			annotation: annotation as string | undefined,
			auto: auto as boolean,
			cycle: cycle as number | undefined,
			tools: tools as string[] | undefined,
			model: model as string | undefined,
			thinkingLevel: thinkingLevel as string | undefined,
			output: output as Record<string, unknown> | undefined,
			instructions: parsed.body.trim(),
			path,
			source,
		},
	};
}
