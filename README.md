# Model Roles

omp's model roles for Pi Roam: named routing slots for chat turns, subagents and specialized work.

The Roles page is the same hub omp shows: **All 16**, **Chat 11**, **Kinds 5**. It lists each role's model and
thinking level, and its chat roles replace the composer's model/thinking switchers with one role switcher.

## Roles

Chat roles route interactive sessions, utilities and subagents:

| Role | Routes |
| --- | --- |
| `default` | Normal interactive turns and the main-session default. |
| `smol` | Fast, low-cost utility work and the default handoff target. |
| `slow` | Difficult reasoning and review where extra latency is acceptable. |
| `vision` | Image inspection when a vision-capable model is needed. |
| `plan` | Architecture and planning in plan mode. |
| `commit` | Commit-message generation. |
| `tiny` | Very small background work such as titles, memory helpers and speech cleanup. |
| `memory` | Memory extraction and consolidation helpers. |
| `task` | General subagent work when an agent does not name another model. |
| `advisor` | Independent review model that watches a session and sends notes back. |
| `widget` | Generating live status widgets for long-running background jobs. |

Kind roles route non-chat models:

| Role | Routes |
| --- | --- |
| `image` | Image generation models. |
| `web` | Web search engines and search-capable models. |
| `speech` | Text-to-speech models. |
| `dictation` | Speech-to-text models. |
| `judge` | Fast yes/no judgment for `find`, tool interceptor rules and `eval` `judge()`. |

## Files

One role is one Markdown file:

```yaml
---
format: 1
kind: chat                   # chat (default) or kind
name: default
description: Normal interactive turns and the main-session default.
model: provider/model        # optional; omitted means auto
thinkingLevel: auto          # optional
---
```

`kind`, `name` and `description` are required. The body is optional; model roles are routing slots, not personas.
`tools`, `model`, `thinkingLevel` and `output` stay accepted for a role that also spawns work. `spawns`,
`autoloadSkills` and `read-summarize` are rejected because Pi Roam cannot honor them.

- `~/.config/pi/roles/*.md` — user roles.
- `~/.config/pi/roles/bundled/*.md` — managed copies of this repo's `roles/`.
- `~/.config/pi/roles.json` — the disabled list and the optional `retry` block.
- `~/.config/pi/roles.catalog.json` — the resolved catalog, read by other plugins as a file contract.
- `~/.config/pi/skills/pi-roam-roles/roles/SKILL.md` — the roles index skill.

A user role overrides a bundled role of the same name. The plugin refreshes the catalog, skill and page whenever a
file or the disabled list changes. Files are machine-local: a session on another machine sees the roles installed
there.

## Composer switcher

For a session, the plugin replaces the built-in model and thinking pickers with the **model chip** omp shows, naming
the model in use; pressing it opens omp's Roles view: All/Chat/Kinds tabs, role annotations and cycle chips, model and thinking columns, and a detail column with
the selected model's facts. Picking a role writes its model choice to that conversation through the session agent's
Configure. Pi has no `auto` thinking level, so a role asking for `auto` applies `medium`. Kind roles are listed but not
offered as conversation routes.

The sidebar switches the view: **Roles**, **All models**, or one provider. In a models view the list shows each
offered model with its id and context window, the detail column shows its facts and the roles that route to it, and
**Use model** writes that model directly to the conversation (keeping the current thinking level on the same model,
otherwise `medium` for a reasoning model and `off` for one that does not reason). Role chips jump back to that role.

## Fallback models

`roles.json` mirrors omp's retry configuration:

```json
{
  "disabled": [],
  "retry": {
    "modelFallback": true,
    "fallbackChains": {
      "console-ollama-cloud/*": ["opencode/*"],
      "judge": ["opencode/jev-1.14"]
    }
  }
}
```

A chain is looked up by the role's name first, then by the role model's provider wildcard. The first usable entry
becomes `fallbackModel` in `roles.catalog.json` and in the roles skill. A destination `provider/*` keeps the role's
model id and changes only the provider, as omp does.

The plugin also exposes `role_spawn_with_fallback`, a direct tool that delegates to the native subagent spawn and
retries once with the fallback model when Pi refuses the primary one. It resolves a provider display name to its id
and passes the native answer through, adding `retried`.

## Install

```sh
git clone https://github.com/ekajaya740/pi-roam-agent-role
pi-roam plugin install ./pi-roam-agent-role
```

During development: `pi-roam plugin install ~/Documents/01-Projects/pi-roam-agent-role`.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```

`npm run check` runs TypeScript, Biome and `pi-roam plugin check`.

See [CREDITS.md](./CREDITS.md).
