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
- `~/.config/pi/roles.json` — `{ "disabled": ["slug"] }`.
- `~/.config/pi/roles.catalog.json` — the resolved catalog, read by other plugins as a file contract.
- `~/.config/pi/skills/pi-roam-roles/roles/SKILL.md` — the roles index skill.

A user role overrides a bundled role of the same name. The plugin refreshes the catalog, skill and page whenever a
file or the disabled list changes. Files are machine-local: a session on another machine sees the roles installed
there.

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
