// Which role a task uses: a task is a phrase work is named by ("commit message", "plan", "subagent"), resolved
// against the role files' names, annotations and descriptions. One unique match is the role; several are reported as
// candidates instead of guessing, so a caller can check the routing. A disabled role is not used: when an enabled role
// matches the same task too, only the enabled ones count.

/** The part of a role task resolution reads: what the catalog and the page both carry. */
export type TaskRole = {
	readonly name: string;
	readonly description: string;
	readonly annotation?: string;
	readonly enabled?: boolean;
};

/** How a task matched a role: its name, its annotation, its description phrase, or its words. */
export type TaskBasis = "name" | "annotation" | "description" | "words";

export type TaskCandidate<R extends TaskRole = TaskRole> = {
	readonly role: R;
	readonly basis: TaskBasis;
};

export type TaskResolution<R extends TaskRole = TaskRole> =
	| { readonly kind: "role"; readonly candidate: TaskCandidate<R> }
	| { readonly kind: "ambiguous"; readonly candidates: readonly TaskCandidate<R>[] }
	| { readonly kind: "none" };

const STOPWORDS = new Set([
	"a",
	"an",
	"the",
	"of",
	"for",
	"to",
	"and",
	"or",
	"with",
	"in",
	"on",
	"by",
	"at",
	"as",
	"is",
	"it",
	"this",
	"that",
	"from",
	"into",
	"be",
	"are",
]);

/** Lowercase words only: punctuation and hyphens become spaces. */
export function normalize(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/gu, " ")
		.trim();
}

/** A word without its common English endings, so "titles" and "title", "generating" and "generation" agree. */
export function stem(word: string): string {
	let stemmed = word;
	if (/(?:s|x|z|ch|sh)es$/u.test(stemmed)) stemmed = stemmed.replace(/es$/u, "");
	else if (stemmed.endsWith("s") && !stemmed.endsWith("ss")) stemmed = stemmed.slice(0, -1);
	stemmed = stemmed
		.replace(/ations?$/u, "at")
		.replace(/ions?$/u, "")
		.replace(/ings?$/u, "")
		.replace(/ate$/u, "at")
		.replace(/ed$/u, "");
	return stemmed.replace(/([bdgmnprt])\1$/u, "$1");
}

/** Whether `phrase` (normalized) is a whole-word phrase of `text` (normalized). */
function phraseIn(phrase: string, text: string): boolean {
	return ` ${text} `.includes(` ${phrase} `);
}

/** Whether every meaningful word of `query` matches a word of the role's name, annotation or description. */
function wordsMatch(query: string, role: TaskRole): boolean {
	const wanted = query.split(" ").filter((word) => word.length >= 3 && !STOPWORDS.has(word));
	if (wanted.length === 0) return false;
	const have = normalize([role.name, role.annotation ?? "", role.description].join(" "))
		.split(" ")
		.filter((word) => word !== "")
		.map(stem);
	return wanted.every((word) => {
		const target = stem(word);
		return have.some((candidate) => candidate === target);
	});
}

/** Resolves a task phrase to its role, or to the candidates that tie, or to none. */
export function resolveTask<R extends TaskRole>(roles: readonly R[], task: string): TaskResolution<R> {
	const query = normalize(task);
	if (query === "") return { kind: "none" };
	const stages: readonly { readonly basis: TaskBasis; readonly test: (role: R) => boolean }[] = [
		{ basis: "name", test: (role) => normalize(role.name) === query },
		{ basis: "annotation", test: (role) => role.annotation !== undefined && normalize(role.annotation) === query },
		{ basis: "description", test: (role) => phraseIn(query, normalize(role.description)) },
		{ basis: "words", test: (role) => wordsMatch(query, role) },
	];
	for (const stage of stages) {
		const matched = roles.filter(stage.test).map((role) => ({ role, basis: stage.basis }));
		if (matched.length === 0) continue;
		const enabled = matched.filter((candidate) => candidate.role.enabled !== false);
		const pool = enabled.length > 0 ? enabled : matched;
		if (pool.length === 1) {
			const only = pool[0];
			if (only !== undefined) return { kind: "role", candidate: only };
		}
		return { kind: "ambiguous", candidates: pool };
	}
	return { kind: "none" };
}
