// Role usage statistics: one JSON line per use in `roles.usage.jsonl`, written by the composer's picker and the spawn
// tool, summarized per role for the Roles page. A direct model pick (no role) is counted under its `provider/model`.

/** One recorded use: when, which role (or direct model), and how it was picked. */
export type UsageEvent = {
	readonly at: string;
	readonly role: string | null;
	readonly via: string;
	readonly model?: string;
};

/** One role's (or direct model's) count. */
export type RoleUsage = {
	readonly role: string;
	readonly uses: number;
	readonly lastUsedAt: string | null;
	readonly byVia: Readonly<Record<string, number>>;
};

export type UsageSummary = {
	readonly total: number;
	readonly roles: readonly RoleUsage[];
};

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
		const model = typeof value.model === "string" ? value.model : undefined;
		if (role === null && model === undefined) continue;
		events.push({ at: value.at, role, via, ...(model === undefined ? {} : { model }) });
	}
	return events;
}

/** One event as a line of the usage file. */
export function usageLine(event: UsageEvent): string {
	return `${JSON.stringify(event)}\n`;
}

/** The uses per role, every catalog role listed (unused ones with 0), busiest first. */
export function summarize(events: readonly UsageEvent[], roles: readonly string[]): UsageSummary {
	const byRole = new Map<string, { uses: number; lastUsedAt: string | null; byVia: Record<string, number> }>();
	for (const name of roles) byRole.set(name, { uses: 0, lastUsedAt: null, byVia: {} });
	for (const event of events) {
		const key = event.role ?? event.model ?? "unknown";
		const entry = byRole.get(key) ?? { uses: 0, lastUsedAt: null, byVia: {} };
		entry.uses += 1;
		entry.byVia[event.via] = (entry.byVia[event.via] ?? 0) + 1;
		if (entry.lastUsedAt === null || event.at > entry.lastUsedAt) entry.lastUsedAt = event.at;
		byRole.set(key, entry);
	}
	const order = new Map(roles.map((name, index) => [name, index]));
	return {
		total: events.length,
		roles: [...byRole.entries()]
			.map(([role, entry]) => ({ role, ...entry, byVia: { ...entry.byVia } }))
			.sort(
				(left, right) =>
					right.uses - left.uses ||
					(order.get(left.role) ?? order.size) - (order.get(right.role) ?? order.size) ||
					left.role.localeCompare(right.role),
			),
	};
}
