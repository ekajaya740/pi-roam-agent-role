# Model Roles

omp's model roles for Pi Roam: named routing slots for chat turns, subagents and specialized work.

The Role stats page lists the roles omp knows: **All 16**, **Chat 11**, **Kinds 5**, each with its model and thinking
level, a task lookup, the on/off switches and the usage statistics. **Edit** on a role (or **New role**) opens the
editor where a person sets the model and thinking level the role routes to — picked from the models offered here, or
**No model** for auto — and writes `~/.config/pi/roles/<name>.md` (a bundled role is copied to the user layer first).
This is the one place model routing is set: other plugins, like Roster, only name roles. It is its own app: open it from the **Role stats**
tile on Home or the command menu's **Role stats…** command (found by "stats", "statistics", "roles" and "usage").

Roles are routing slots, used on demand: the agent asks `role_for_task` which role a task uses and spawns a subagent
at that role with `role_spawn_with_fallback`; nothing is "switched" to a role by hand. The composer's model chip
opens the Models hub (below).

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

## Composer hub

For a session, the plugin replaces the built-in model and thinking pickers with one **model chip** naming the model
in use; pressing it opens the **Models** hub: the three-pane dialog omp shows — Roles, All models and each provider in
the sidebar, the list in the middle (All / Chat / Kinds tabs for roles; models with their context sizes), and the
selected item on the right. Picking a role or a model applies it at once and leaves the dialog open (close with Close,
Escape, the phone × or a click outside).

- **Roles**: the detail column shows and edits the selected role — its description, annotation, kind and cycle, an
  **Active — this conversation** badge while it is the conversation's role, and the **Model and thinking** picker
  (an offered model or No model, and the thinking level); **Save** writes the role file.
- **All models** and each provider: the detail column shows the model's facts (context, price, reasoning, provider,
  thinking) and the roles that route to it.

A press on a chat role makes it the conversation's role and writes its model and thinking level to the conversation; a
kind role is never applied to a conversation (it is used on demand by its tools). A press on a model picks it and
changes the conversation's role to the one routing to that model and thinking level (when one matches), so a direct
model change updates the role too. The role a conversation runs at is remembered per conversation; the detail pane
names it and the chip shows it on a phone. Focus moves to the search field when the dialog opens and returns to the
chip when it closes; arrow keys move through the rows and Tab stays inside. **`/model`** typed in the composer opens
the hub too, and the command menu's **Model…** command (Cmd+K, found by `/model` and "change role"; default key
**Alt+M**) does the same from anywhere in the composer.

## How roles are used

A role is read when a task needs it, never picked for a conversation:

- `role_for_task` answers which role a task uses (by name, annotation, description phrase or words), its model,
  thinking level and fallback model, and whether this session's providers offer that model.
- `role_spawn_with_fallback` spawns a subagent at a role's route, retrying once with the role's fallback model when Pi
  refuses the primary one.
- Kind roles (`image`, `web`, `speech`, `dictation`, `judge`) are read by the plugins that use those models.

The roles skill (`~/.config/pi/skills/pi-roam-roles/roles/SKILL.md`) lists the enabled roles and their routes, so an
agent knows which role to ask for.

## Which role a task uses

The `role_for_task` tool answers which role a task uses and whether that role's routing works here:

- `role_for_task({ task: "commit message" })` resolves the phrase against the role files' names, annotations and
  descriptions (name first, then annotation, then description phrase, then words, endings ignored). It answers the role,
  how it matched, its model, thinking level and fallback model, and whether this session's providers offer that model
  (`available`: `true`, `false` with a note, or `"unchecked"` for a kind Pi has no model type for). A tie answers its
  `candidates` instead of guessing; an unknown task answers the roles to choose from.
- It also answers `current`: the calling conversation's model and thinking level and every enabled role they match, so
  you can check which role is in effect.
- Omit `task` to list every role's route.

The Role stats page has the same lookup in a box above the tabs: type a task and it names the role, its model and its
thinking level.

`role_spawn_with_fallback` takes a `role` name beside `model`: it reads the role's model, fallback model and thinking
level from the catalog, refuses a disabled role, and answers the `role` and `model` it used beside `retried`.

## Usage statistics

The plugin records each time a role is used:

- a subagent spawned with `role_spawn_with_fallback` given a `role` (`spawn`),
- a direct model picked in the Models hub (`model`, counted under `provider/model`),
- a model change made outside the hub (`session`).

Earlier versions also recorded role picks from the hub (`picker`); those lines stay in the file and are summarized the
same way. Each use is one JSON line appended to `~/.config/pi/roles.usage.jsonl` (`PI_ROAM_ROLES_USAGE` overrides the
path): `at`, `role` (or `model`), `via`, and where it happened: `session` (the session's id) and `conversation`. The
Role stats page has a **Usage** tab with two views:

- **By role**: every used role, busiest first, with its uses, the number of sessions it was used in, its last use and
  how it was used;
- **By session**: every session that used a role, most recently used first, named from the session (a use recorded
  before sessions were kept, or without one, sits under "Session not recorded"), with the roles it used busiest first,
  each role's uses and how it was used.

The tab also has a **Clear statistics** button; every role row in the All/Chat/Kinds tabs shows its use count.
Statistics are machine-local, like the role files, and best effort: a failed write never stops a pick or a spawn.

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
npm run test:page
```

`npm run check` runs TypeScript, Biome and `pi-roam plugin check`. `npm run test:page` opens the Role stats page in Chromium
(a phone's viewport) and needs a Chromium (`CHROMIUM_BIN`, else Chrome or Chromium on the `PATH`).

See [CREDITS.md](./CREDITS.md).
