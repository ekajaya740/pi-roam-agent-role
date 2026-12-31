// The `role_for_task` tool: which role a task uses, what model that role resolves to in this session, and which roles
// the calling conversation's current model and thinking level match. Always installed beside `role_spawn_with_fallback`.

import type { Context } from "@earendil-works/pi-roam/v1";
import { map, obj, opt, str, unknown } from "@earendil-works/pi-roam/v1";
import type { ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Catalog, type CatalogRole, readCatalog } from "./catalog.ts";
import {
	checkModel,
	type ModelsLike,
	modelTypeOf,
	parseSelector,
	providerId,
	type Route,
	thinkingOf,
	thinkingOn,
} from "./route.ts";
import { resolveTask } from "./tasks.ts";

/** The calling conversation's model as the tool sees it. */
export type CurrentModel = {
	readonly provider: string;
	readonly model: string;
	readonly thinking: string;
};

/** One role's routing as the tool answers it. */
export type RoleRoute = {
	readonly role: string;
	readonly enabled: boolean;
	readonly kind: "chat" | "kind";
	readonly description: string;
	readonly model: string | null;
	readonly thinking: string;
	readonly fallbackModel: string | null;
	readonly route: Route | null;
	readonly fallback: Route | null;
	readonly file: string;
};

const Args = obj({
	task: opt(str({ max: 200 })),
});

/** The thinking level a role runs at on its model: clamped to the levels that model offers (max on DeepSeek for xhigh). */
export function roleThinking(role: CatalogRole, models: ModelsLike): string {
	if (role.model === undefined) return thinkingOf(role.thinkingLevel);
	const parsed = parseSelector(role.model);
	if (parsed === undefined) return thinkingOf(role.thinkingLevel);
	const provider = providerId(parsed, models) ?? parsed.named;
	return thinkingOn(provider, parsed.modelId, role.thinkingLevel, models);
}

/** One role's route: its model and thinking level, checked against the session's providers. */
export function describeRole(role: CatalogRole, models: ModelsLike): RoleRoute {
	const type = modelTypeOf(role);
	return {
		role: role.name,
		enabled: role.enabled,
		kind: role.kind,
		description: role.description,
		model: role.model ?? null,
		thinking: roleThinking(role, models),
		fallbackModel: role.fallbackModel ?? null,
		route: role.model === undefined ? null : checkModel(role.model, role.thinkingLevel, type, models),
		fallback:
			role.fallbackModel === undefined ? null : checkModel(role.fallbackModel, role.thinkingLevel, type, models),
		file: role.path,
	};
}

/** The enabled roles whose model and thinking level are the given model's: the roles in effect for a conversation. */
export function rolesUsing(
	roles: readonly CatalogRole[],
	models: ModelsLike,
	current: CurrentModel | undefined,
): string[] {
	if (current === undefined) return [];
	const currentThinking = thinkingOn(current.provider, current.model, current.thinking, models);
	return roles
		.filter((role) => {
			if (!role.enabled || role.model === undefined) return false;
			const parsed = parseSelector(role.model);
			if (parsed === undefined) return false;
			const provider = providerId(parsed, models) ?? parsed.named;
			return (
				provider === current.provider &&
				parsed.modelId === current.model &&
				thinkingOn(provider, parsed.modelId, role.thinkingLevel, models) === currentThinking
			);
		})
		.map((role) => role.name);
}

function currentPart(
	roles: readonly CatalogRole[],
	models: ModelsLike,
	current: CurrentModel | undefined,
): { readonly provider: string; readonly model: string; readonly thinking: string; readonly roles: string[] } | null {
	if (current === undefined) return null;
	return { ...current, roles: rolesUsing(roles, models, current) };
}

/** The answer for a task phrase: the role it uses, or the candidates that tie, or the roles to choose from. */
export function taskAnswer(catalog: Catalog, task: string, models: ModelsLike, current: CurrentModel | undefined) {
	const here = currentPart(catalog.roles, models, current);
	const resolution = resolveTask(catalog.roles, task);
	if (resolution.kind === "role") {
		const role = resolution.candidate.role;
		const described = describeRole(role, models);
		return {
			task,
			match: resolution.candidate.basis,
			...described,
			...(role.enabled
				? {}
				: { note: `role ${role.name} is disabled in ~/.config/pi/roles.json, so no role is used for this task` }),
			current: here,
		};
	}
	if (resolution.kind === "ambiguous") {
		return {
			task,
			match: "ambiguous",
			candidates: resolution.candidates.map((candidate) => ({
				role: candidate.role.name,
				match: candidate.basis,
				enabled: candidate.role.enabled,
				model: candidate.role.model ?? null,
				thinking: roleThinking(candidate.role, models),
				description: candidate.role.description,
			})),
			current: here,
		};
	}
	return {
		task,
		match: "none",
		roles: catalog.roles.map((role) => ({
			role: role.name,
			enabled: role.enabled,
			description: role.description,
		})),
		current: here,
	};
}

/** The answer with no task: every role's route, and the roles the calling conversation's model matches. */
export function listAnswer(catalog: Catalog, models: ModelsLike, current: CurrentModel | undefined) {
	return {
		roles: catalog.roles.map((role) => describeRole(role, models)),
		current: currentPart(catalog.roles, models, current),
	};
}

/** The `role_for_task` tool. */
export function roleForTask() {
	return defineTool({
		name: "role_for_task",
		description:
			'Which model role a task uses: resolves a task phrase (such as "commit message", "plan", "subagent" or "title") to its role in the role files, and answers that role\'s model, thinking level, fallback model and whether this session\'s providers offer that model. Also answers which roles the calling conversation\'s current model and thinking level match. Omit `task` to list every role\'s route.',
		parameters: Args,
		structuredOutputSchema: map(unknown()),
		direct: true,
		scope: "main",
		execute: async (args, api: ToolExecutionApi, context: Context) => {
			const catalog = readCatalog();
			const agent = await api.agent(context);
			const models = api.models as unknown as ModelsLike;
			const current: CurrentModel | undefined =
				agent.model === undefined
					? undefined
					: {
							provider: agent.model.provider,
							model: agent.model.modelId,
							thinking: thinkingOn(agent.model.provider, agent.model.modelId, agent.thinkingLevel, models),
						};
			const task = args.task?.trim() ?? "";
			const answer = task === "" ? listAnswer(catalog, models, current) : taskAnswer(catalog, task, models, current);
			return answered(answer as never);
		},
	});
}
