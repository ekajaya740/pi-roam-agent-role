// Role usage statistics: one JSON line per use in `roles.usage.jsonl`, written by the composer's picker and the spawn
// tool, summarized per role and per session for the Roles page. A direct model pick (no role) is counted under its
// `provider/model`.

/** One recorded use: when, which role (or direct model), how it was picked and where (session and conversation). */
export type UsageEvent = {
	readonly at: string;
	readonly role: string | null;
	readonly via: string;
	readonly model?: string;
	readonly session?: string;
	readonly conversation?: string;
};

/** One role's (or direct model's) count: uses, last use and how each was used. */
export type RoleUsage = {
	readonly role: string;
	readonly uses: number;
	readonly lastUsedAt: string | null;
	readonly byVia: Readonly<Record<string, number>>;
};

/** One role's count overall: its uses, and in how many distinct sessions it was used. */
export type TotalRoleUsage = RoleUsage & {
	readonly sessions: number;
};

/** One session's uses: its total, last use and which roles it used, busiest first. */
export type SessionUsage = {
	/** The session's id (its workspace), or null for a use recorded without one. */
	readonly session: string | null;
	readonly total: number;
	readonly lastUsedAt: string | null;
	readonly roles: readonly RoleUsage[];
};

export type UsageSummary = {
	readonly total: number;
	readonly roles: readonly TotalRoleUsage[];
	readonly sessions: readonly SessionUsage[];
};

/** One running count of uses. */
type Counts = { uses: number; lastUsedAt: string | null; byVia: Record<string, number> };

function emptyCounts(): Counts {
	return { uses: 0, lastUsedAt: null, byVia: {} };
}

function add(counts: Counts, event: UsageEvent): void {
	counts.uses += 1;
	counts.byVia[event.via] = (counts.byVia[event.via] ?? 0) + 1;
	if (counts.lastUsedAt === null || event.at > counts.lastUsedAt) counts.lastUsedAt = event.at;
}

function roleUsage(role: string, counts: Counts): RoleUsage {
	return { role, uses: counts.uses, lastUsedAt: counts.lastUsedAt, byVia: { ...counts.byVia } };
}

function optional(value: unknown): string | undefined {
	return typeof value === "string" && value !== "" ? value : undefined;
}

/** The usage file's lines as events: a blank, torn or foreign line is skipped. */
export function parseUsage(text: string): UsageEvent[] {
	const events: UsageEvent[] = [];
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		if (trimmed === "") continue;
		let parsed: unknown;
		try {
			parsed = JSON.parse(trimmed);
		} catch {
			continue;
		}
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
		const value = parsed as Record<string, unknown>;
		if (typeof value.at !== "string") continue;
		const role = typeof value.role === "string" ? value.role : null;
		const via = typeof value.via === "string" ? value.via : "picker";
		const model = optional(value.model);
		const session = optional(value.session);
		const conversation = optional(value.conversation);
		if (role === null && model === undefined) continue;
		events.push({
			at: value.at,
			role,
			via,
			...(model === undefined ? {} : { model }),
			...(session === undefined ? {} : { session }),
			...(conversation === undefined ? {} : { conversation }),
		});
	}
	return events;
}

/** One event as a line of the usage file. */
export function usageLine(event: UsageEvent): string {
	return `${JSON.stringify(event)}\n`;
}

/**
 * The uses per role (every catalog role listed, unused ones with 0, busiest first) and per session (most recently used
 * first, its roles busiest first; uses recorded without a session under `session: null`).
 */
export function summarize(events: readonly UsageEvent[], roles: readonly string[]): UsageSummary {
	const byRole = new Map<string, Counts>();
	const roleSessions = new Map<string, Set<string>>();
	for (const name of roles) byRole.set(name, emptyCounts());
	const bySession = new Map<string | null, { counts: Counts; roles: Map<string, Counts> }>();
	for (const event of events) {
		const key = event.role ?? event.model ?? "unknown";
		const counts = byRole.get(key) ?? emptyCounts();
		add(counts, event);
		byRole.set(key, counts);
		if (event.session !== undefined) {
			const seen = roleSessions.get(key) ?? new Set<string>();
			seen.add(event.session);
			roleSessions.set(key, seen);
		}
		const session = event.session ?? null;
		let entry = bySession.get(session);
		if (entry === undefined) {
			entry = { counts: emptyCounts(), roles: new Map() };
			bySession.set(session, entry);
		}
		add(entry.counts, event);
		const inside = entry.roles.get(key) ?? emptyCounts();
		add(inside, event);
		entry.roles.set(key, inside);
	}
	const order = new Map(roles.map((name, index) => [name, index]));
	const roleRows: TotalRoleUsage[] = [...byRole.entries()]
		.map(([role, counts]) => ({ ...roleUsage(role, counts), sessions: roleSessions.get(role)?.size ?? 0 }))
		.sort(
			(left, right) =>
				right.uses - left.uses ||
				(order.get(left.role) ?? order.size) - (order.get(right.role) ?? order.size) ||
				left.role.localeCompare(right.role),
		);
	const sessionRows: SessionUsage[] = [...bySession.entries()]
		.map(([session, entry]) => ({
			session,
			total: entry.counts.uses,
			lastUsedAt: entry.counts.lastUsedAt,
			roles: [...entry.roles.entries()]
				.map(([role, counts]) => roleUsage(role, counts))
				.sort((left, right) => right.uses - left.uses || left.role.localeCompare(right.role)),
		}))
		.sort(
			(left, right) =>
				(left.session === null ? 1 : 0) - (right.session === null ? 1 : 0) ||
				(right.lastUsedAt ?? "").localeCompare(left.lastUsedAt ?? "") ||
				right.total - left.total ||
				(left.session ?? "").localeCompare(right.session ?? ""),
		);
	return { total: events.length, roles: roleRows, sessions: sessionRows };
}
