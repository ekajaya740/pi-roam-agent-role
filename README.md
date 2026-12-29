# Agent Role

Markdown role presets for Pi Roam subagents.

One role is one Markdown file with omp-compatible frontmatter:

```yaml
---
format: 1
name: reviewer
description: Code review specialist for quality and regression risk.
tools: [read, grep, glob, bash, lsp]
model: provider/model        # optional; omitted inherits
thinkingLevel: medium        # optional
output: {...}                # optional JSON schema → spawn schema
---
The role's prompt.
```

`name` and `description` are required; `tools` is the hard boundary and, when omitted, grants full access exactly as
omp does. `spawns`, `autoloadSkills` and `read-summarize` are rejected because Pi Roam cannot honor them.

## Files

- `~/.config/pi/roles/*.md` — user roles.
- `~/.config/pi/roles/bundled/*.md` — managed copies of this repo's `roles/`.
- `~/.config/pi/roles.json` — the disabled list and the optional `retry` block.
- `~/.config/pi/roles.catalog.json` — the resolved catalog, read by other plugins as a file contract.
- `~/.config/pi/skills/pi-roam-roles/roles/SKILL.md` — the roles index skill.

A user role overrides a bundled role of the same name. The plugin refreshes the catalog, skill and page whenever a
file or the disabled list changes. Files are machine-local: a session on another machine sees the roles installed
there.

## Fallback models

`roles.json` mirrors omp's retry configuration:

```json
{
  "disabled": [],
  "retry": {
    "modelFallback": true,
    "fallbackChains": {
      "console-ollama-cloud/*": ["opencode/*"],
      "reviewer": ["provider/model"]
    }
  }
}
```

A chain is looked up by the role's name first, then by the role model's provider wildcard. The first usable entry
becomes `fallbackModel` in `roles.catalog.json` and in the roles skill. A destination `provider/*` keeps the role's
model id and changes only the provider, as omp does: `console-ollama-cloud/deepseek` + `opencode/*` →
`opencode/deepseek`. A fallback equal to the primary model is skipped.

The plugin also exposes `role_spawn_with_fallback`, a direct tool that delegates to the native subagent spawn and
retries once with the fallback model when Pi refuses the primary one. It resolves a provider display name to its id
and passes the native answer through, adding `retried`. When a role has a fallback, the skill tells the agent to call
this tool instead of spawning bare.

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
