# Changelog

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
