# Changelog

## [0.14.0]

### Added

- The role chip takes over the model field of the start screen too (the coding app's "What do you want to do?"), so the
  first page's model and thinking pickers are gone and its one model control is the chip, opening the Models hub as a
  session's does. A composer outside a session has no conversation to route, so the chip names the role the sessions
  made there start at — the model the nearest **Session defaults** name — and a pick writes that role's model and
  thinking level into those defaults, as **Set current model as default** does; the hub's badge says "Active — new
  sessions here" and a role row's title says it too. Where the reader may not edit the defaults (so a pick would be
  refused) the chip draws nothing and Pi's own pickers stay. **`/model`** and the **Model…** command work there as
  well, and so does the start screen's own model picker, untouched, whenever the chip is not showing.

### Fixed

- The Models hub no longer loses a role's detail on a phone: the detail column is hidden at phone widths, so the
  selected role's description, its **Model and thinking** editor and the role chips were out of reach there. A tap on
  a role row now opens the role's detail as the Roles view's own screen (its description, meta, the model and thinking
  picker and **Save**, and the role chips), with a **‹ Roles** button back to the list; the hub's modes and closing it
  return to the list as before.

## [0.13.3]

### Fixed

- `role_spawn_with_fallback` also retries once with the fallback model when the primary model's provider fails on the
  model: a rate limit (429), a busy or unavailable upstream (5xx), or the router rejecting the request for that model
  (`upstream_rejected_request`). Before, it only retried when Pi refused the model as not offered, so a provider that
  rate limited or rejected the model ended the spawn with no fallback. A bad request or a bad credential is still not
  retried.

## [0.13.2]

### Changed

- Every role in the Models hub's Roles list shows its cycle number, not only the roles whose files carry a `cycle`
  field: the roles with one keep their number (`default` 1, `smol` 2) and the rest follow in catalog order (chat roles,
  then kind roles), numbered on from there. The detail column shows the same number.

## [0.13.1]

### Fixed

- Thinking levels are resolved against the model a role routes to, as Pi clamps them: a role written `xhigh` (or `max`)
  runs at the model's top tier — `max` on DeepSeek-style models, `xhigh` on models that name it so. The hub's role
  rows and detail, `role_for_task`, `role_spawn_with_fallback` and saving from the role editor all use that level,
  and a role matches a conversation at either name. The role detail notes when the role file's level differs.

## [0.13.0]

### Changed

- The Role stats app is removed: no **Role stats** page, no tile on Home, no **Role stats…** command and no usage
  statistics (uses are no longer recorded to `roles.usage.jsonl`). Roles are listed, applied and edited in the
  composer's **Models** hub; the plugin's server keeps only the catalog and role-model routes, and the disabled list
  stays in `~/.config/pi/roles.json`.

## [0.12.6]

### Fixed

- The Models hub lifts the Elanor modal popup's max-height cap so it fills a phone's screen edge to edge.

## [0.12.5]

### Fixed

- The Models hub fills a phone's screen again (the modal viewport carries no padding around it).

## [0.12.4]

### Fixed

- Closing the Models hub returns focus to the model chip.

## [0.12.3]

### Fixed

- The Models hub is an Elanor modal (Base UI dialog) again instead of a hand-made overlay, so the model and thinking
  pickers opened from the role editor paint above the hub instead of being covered by it; the modal also gets the
  platform's focus trap and focus return for free.

## [0.12.2]

### Changed

- The hub's detail column is wider (340px, sidebar 180px) so the role editor's model and thinking pickers read in full.

## [0.12.1]

### Fixed

- A role's model picker in the hub's detail column resolves the role's provider name to the offered provider, so the
  current model shows as offered (not "Not available here") and saving writes the provider's name as the role files do.

## [0.12.0]

### Changed

- Picking a role or a model in the Models hub no longer closes the dialog: the pick applies at once (a role writes its
  model and thinking level to the conversation; a model also updates the conversation's role to the one routing to
  it), the ✓ moves, and the hub stays open until Close, Escape, the phone × or a click outside.
- The Roles view's detail column shows and edits the selected role: its name (with an "Active — this conversation"
  badge while it is the conversation's role), description, annotation, kind and cycle, and the **Model and thinking**
  picker (an offered model or No model, and the thinking level). **Save** writes the role file through the plugin's
  model route and refreshes the catalog. Context, price and reasoning stay in the All models and provider views.

## [0.11.1]

### Changed

- The composer's Models hub is the three-pane dialog again (sidebar Roles / All models / providers, All/Chat/Kinds tabs,
  detail column) instead of the 0.10 popover; only its UI and UX changed: theme tokens, focus rings, hover only on
  hover-capable devices, press feedback, an open animation honouring reduced motion, wrapped model ids, tabular
  numbers, and dialog semantics (focus moves to the search field and returns to the chip, Tab stays inside, arrow keys
  move through the rows, Escape, Close, the phone × and a click outside close it). The phone keeps its full-screen hub.
- Clicking a role in the Roles view applies it: it becomes the conversation's role and writes its model and thinking
  level (kind roles stay read-only, used on demand by their tools); hovering or focusing a row previews its facts.
  Clicking a model picks it and changes the conversation's role to the one routing to that model and thinking level
  (remembered per conversation). The Role stats… button is gone from the hub's footer.
- The "Cleared roles fall back to auto-selection" hint and "Source: configured" fact are gone; the search placeholder
  follows the view.

## [0.11.0]

### Added

- The Role stats page edits roles: **Edit** on a role or **New role** opens an editor with a model and thinking-level
  picker (the offered models, or No model for auto) and, for a new role, its name and description. Saving writes
  `~/.config/pi/roles/<name>.md` (a bundled role is copied to the user layer first).
- `POST /x/ekajaya.role/model`: save a role's model and thinking level, or create a new custom chat role.
- `createRole` and validation in `writeRoleModel` in the catalog module.

## [0.10.1]

### Fixed

- In the Models popover the active **Thinking** level and the current model row now stand out clearly; a model's
  roles line shows up to three roles and "+N" (the full list on hover); a role row shows a caret and a background
  when it is expanded.

## [0.10.0]

### Changed

- The composer's Models hub is a 420px popover above the model chip (a bottom sheet on a phone) with two views.
  **Models** (default): search, a **Thinking** control for the current model, the offered models grouped by provider
  (current provider and model first, the current one checked); a press picks the model and closes; each model lists the
  roles that route to it. **Roles**: the catalog read-only — rows expand in place to show the description and the
  model's context, price and reasoning. The three-pane layout, sidebar, detail column, role chips, facts footer and
  Use model button are gone, and thinking can be changed again.
- Keyboard and pointer: dialog semantics, focus moves to the search field and returns to the chip, Tab stays inside,
  arrow keys move through the rows, Escape, the × and a click outside close it; focus rings, press feedback and hover
  only on hover-capable devices; the panel uses the page's theme tokens, model ids wrap instead of ellipsizing, and
  the phone sheet has larger targets.

## [0.9.1]

### Fixed

- The composer's model chip opens the Models hub again (it replaces the default model selector), and the hub's
  **Use role** button is gone: roles are read-only there, used on demand by the tools (a subagent spawned at a role),
  never applied to a conversation. **Use model** still picks a model and thinking level for the conversation, and the
  hub's **Role stats…** button opens the Role stats page.

## [0.9.0]

### Removed

- The composer's Models hub and role switcher: roles are not chosen for a conversation. A conversation keeps Pi's own
  model and thinking pickers, and roles are routing slots used on demand (`role_for_task`, `role_spawn_with_fallback`,
  the kind tools). The role chip, the hub, the **Model…** command and the `/model` completion are gone.

### Changed

- Usage statistics record a role actually used: a subagent spawned with `role_spawn_with_fallback` given a `role`
  (`spawn`). Earlier `picker`, `model` and `session` lines already in `roles.usage.jsonl` stay and are summarized the
  same way; Clear statistics on the Role stats page empties them.

### Kept

- The Role stats page (Home tile and **Role stats…** command): the role catalog with its toggles, the task lookup and
  the Usage tab (**By role** / **By session**).

## [0.8.4]

### Changed

- The page is named **Role stats** instead of "Roles", so it is clear where the statistics live: the Home tile, the
  page title, the command menu's **Role stats…** command (found by "stats", "statistics", "roles" and "usage") and the
  **Role stats…** button in the composer's Models hub. The Usage tab's two views are **By role** and **By session**, and
  the disabled-role notes say "the Role stats page".

## [0.8.3]

### Fixed

- A disabled **Use role** button looks disabled (dimmed, default cursor), and a kind role's footer no longer doubles the
  full stop before "Used on demand by its tools, not by a conversation".

## [0.8.2]

### Added

- The Roles page (and its Usage statistics) is easy to reach: a **Roles** tile on Home, a **Roles…** command in the
  command menu (found by "roles" and "usage"), and a **Roles page…** button in the composer's Models hub footer.

### Fixed

- The Models hub offers **Use role** only for chat roles: kind roles are used on demand by their tools, so the button
  stays disabled for them and the footer says so. The button's tooltip says what it does: it sets this conversation's
  model and thinking level to the role's, it does not change which role any tool picks.

## [0.8.1]

### Fixed

- The Roles page's Usage tab fits a phone: the summary and a role's figures wrap instead of overflowing, and in the
  Sessions view a session's role sits on two lines (name, uses and how on the first, its bar across the second).

## [0.8.0]

### Added

- Usage statistics per session: every recorded use carries the session's id and its conversation, written by the
  composer's Models hub (a role pick, a direct model pick, a model change made outside the hub) and by
  `role_spawn_with_fallback`. The Roles page's **Usage** tab now has **Roles** and **Sessions** views: Sessions lists
  every session that used a role, most recently used first, named from the session, with the roles it used busiest
  first, each role's uses and how it was used; Roles also shows in how many sessions each role was used. Uses recorded
  before this version (or without a session) are listed under "Session not recorded".

## [0.7.4]

### Changed

- On a phone the composer's model chip shows the role in use (e.g. `Smol off ▾`) when the current model and thinking
  level match a role, so it is clear which role is active after the hub closes; opening the hub again marks that role
  with a check, and a model in All models that is in use is marked too.

## [0.7.3]

### Changed

- The Models hub on a phone is a tap-to-pick list: rows are two lines with the role's description (and the model under
  the name), the detail pane and footer are gone (a close button sits in the header), and a tap on a role or model
  applies it at once and closes the hub.

## [0.7.2]

### Fixed

- The Models hub is responsive on a phone: the modal fills the screen, the sidebar becomes a strip across the top, the
  columns narrow, the detail pane sits below the list, and the search field takes its own line.
- `/model` works on a touch screen too: the Send button opens the hub as Enter does on a keyboard, since Enter only adds
  a line there.
- The Roles page narrows on a phone: the model column gives way, the tabs wrap.

## [0.7.1]

### Changed

- The Roles page is drawn with Pi Roam's theme tokens (light and dark), and a model change made outside the Models hub
  (the session's own picker, another device) is recorded as a use in the usage statistics.

### Fixed

- The composer footer keeps the built-in layout: the role trigger sits at the start and the location icon with the
  context, cache and cost figures sit on one line at its end, wrapping as a whole when the composer is narrow (the
  figures no longer stack under the icon).

## [0.7.0]

### Added

- Usage statistics: the composer's Models hub pick, a direct model pick and `role_spawn_with_fallback` with a `role`
  record each use in `~/.config/pi/roles.usage.jsonl`. The Roles page's **Usage** tab lists used roles busiest first
  with uses, last use and how; every role row shows its use count; Clear statistics empties the file.

## [0.6.0]

### Added

- `role_for_task`, a tool that answers which role a task uses (by name, annotation or description), its model,
  thinking level and fallback model, whether this session's providers offer that model, and which roles the calling
  conversation's current model and thinking level match. Omitting `task` lists every role's route.
- The Roles page has a task box: type a task and it names the role, model and thinking level.
- `/model` typed in the composer opens the Models hub, as omp's `/model` does: it is offered in the composer's `/`
  completion, and Enter on a draft of exactly `/model` clears it and opens the hub instead of sending it to the agent.
- The command menu's **Model…** command (Cmd+K, found by `/model` and "change role", default key Alt+M) opens the Models
  hub from the composer too.
- `role_spawn_with_fallback` takes `role` (a role name) and reads its model, fallback model and thinking level from the
  catalog; its answer names the `role` and `model` it used.

### Fixed

- `installBundled()` no longer rewrites unchanged bundled role files, which woke the roles watcher and refreshed in a
  loop.

## [0.5.0]

### Added

- The Roles modal's sidebar works: **Roles**, **All models** and each provider switch the list, search filters the models, and a model's detail shows its facts, the roles that route to it, and **Use model** to pick it directly for the conversation.
- Role chips in the detail column jump to that role's view.
- The composer trigger shows the current thinking (reasoning) level beside the model name.

## [0.4.1]

### Changed

- The Role trigger opens omp's Roles view as a modal instead of a select: All/Chat/Kinds tabs, role annotations and cycle chips, model/thinking columns, and a detail column with model facts.
- Role rows show `auto →` routes for auto-selected roles.
- `annotation`, `auto` and `cycle` are role fields; booleans and integers parse from frontmatter.
- `default` carries its `cycle 1` badge, matching omp.
- The composer chip names the model in use, as omp does, instead of naming the role.

## [0.4.0]

### Changed

- Roles are now omp's 16 model roles: 11 chat roles and the image, web, speech, dictation and judge kinds.
- The Roles page is the omp model hub, with All/Chat/Kinds tabs and model/thinking columns.
- The composer's model and thinking pickers are replaced by one Role switcher; picking a role writes its model choice.
- `kind` is part of the role schema; the body is optional and `thinkingLevel` accepts omp's levels.

## [0.3.0]

### Added

- `role_spawn_with_fallback`, a direct tool that delegates to native spawn and retries once with `fallbackModel`.
- Provider display names resolve to provider ids; wildcard fallbacks keep the model id.
- The roles skill uses the retry tool when a role has a fallback.

## [0.2.0]

### Added

- `retry.modelFallback` and `retry.fallbackChains` in `roles.json`, matching omp's shape.
- Exact role-name and provider-wildcard chains; `provider/*` destinations keep the model id.
- Resolved `fallbackModel` in the catalog, the skill and the Roles page.
- Disable toggles preserve the retry settings.

## [0.1.0]

### Added

- omp-compatible role files with `format`, `name`, `description`, `tools`, `model`, `thinkingLevel`, `output`.
- Six bundled roles: reviewer, security-reviewer, explorer, test-runner, researcher, docs-writer.
- User roles at `~/.config/pi/roles`, bundled roles at `~/.config/pi/roles/bundled`, user-over-bundled precedence.
- Disabled list, resolved `roles.catalog.json`, and the `pi-roam-roles` skill.
- Roles app with catalog, findings and enable/disable.
