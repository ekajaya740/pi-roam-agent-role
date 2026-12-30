// The Role stats page on a phone: its Usage tab lists the roles and the sessions that used them, each session's roles
// within the screen's width. Run with `npm run test:page`.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { openPage, owner, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { homePath } from "@earendil-works/pi-roam/v1/web";
import { RoleApp } from "../../contract.ts";
import { usageLine } from "../../stats.ts";

const REPO = fileURLToPath(new URL("../../", import.meta.url));

// The plugin is copied to a folder outside this repository: a plugin root here would hold this repository's
// node_modules, which the plugin build refuses to read from.
const root = mkdtempSync(join(tmpdir(), "pi-roles-page-"));
const plugin = join(root, "plugin");
cpSync(REPO, plugin, {
	recursive: true,
	filter: (source) => {
		const name = source.slice(REPO.length);
		return !/^(node_modules|test|\.git)(\/|$)/u.test(name);
	},
});
const dirs = {
	PI_ROAM_ROLES_DIR: join(root, "roles"),
	PI_ROAM_ROLES_SETTINGS: join(root, "roles.json"),
	PI_ROAM_ROLES_CATALOG: join(root, "roles.catalog.json"),
	PI_ROAM_ROLES_USAGE: join(root, "roles.usage.jsonl"),
	PI_ROAM_ROLES_SKILL: join(root, "skills", "pi-roam-roles", "roles", "SKILL.md"),
	PI_ROAM_ROLES_BUNDLED: join(plugin, "roles"),
};
Object.assign(process.env, dirs);
mkdirSync(dirs.PI_ROAM_ROLES_DIR, { recursive: true });

const ALPHA = "01900000-0000-7000-8000-000000000001";
const BETA = "01900000-0000-7000-8000-000000000002";
writeFileSync(
	dirs.PI_ROAM_ROLES_USAGE,
	[
		usageLine({ at: "2026-12-30T10:00:00.000Z", role: "smol", via: "picker", session: ALPHA, conversation: "main" }),
		usageLine({ at: "2026-12-30T10:05:00.000Z", role: "smol", via: "spawn", session: ALPHA }),
		usageLine({ at: "2026-12-30T11:00:00.000Z", role: "plan", via: "session", session: BETA, conversation: "main" }),
		usageLine({ at: "2026-12-30T09:00:00.000Z", role: "default", via: "picker" }),
	].join(""),
);
after(() => rmSync(root, { recursive: true, force: true }));

/** Presses the first button under `within` whose text starts with `label`. */
async function press(
	browser: Awaited<ReturnType<typeof openPage>>["browser"],
	within: string,
	label: string,
): Promise<void> {
	await browser.evaluate(`(() => {
		const button = [...document.querySelectorAll("${within} button")].find((item) =>
			(item.textContent ?? "").startsWith("${label}"),
		);
		if (button === undefined) throw new Error("no button ${label}");
		button.click();
	})()`);
}

it("the Usage tab lists roles and their sessions within a phone's width", { timeout: 180_000 }, async () => {
	const opened = await openPage({ plugins: [plugin], as: owner, viewport: PHONE }, context);
	try {
		const browser = opened.browser;
		// Home offers the Role stats page as a tile.
		await opened.open(homePath([]));
		await browser.wait(`!!document.querySelector('[data-app-tile="ekajaya.role.tile"]')`);
		assert.match(await browser.text('[data-app-tile="ekajaya.role.tile"]'), /Role stats/);
		await opened.open(homePath([], RoleApp));
		await browser.wait(`!!document.querySelector("[data-roles-tabs]")`);
		await press(browser, "[data-roles-tabs]", "Usage");
		await browser.wait(`!!document.querySelector("[data-usage-table]")`);
		await press(browser, "[data-usage-views]", "By session");
		await browser.wait(`document.querySelectorAll("[data-usage-sessions] [data-session]").length === 3`);
		const layout = await browser.evaluate<{
			readonly visible: boolean;
			readonly inside: boolean;
			readonly overflow: boolean;
		}>(`(() => {
				const cards = [...document.querySelectorAll("[data-usage-sessions] [data-session]")];
				return {
					visible: cards.every((card) => card.checkVisibility({ visibilityProperty: true, opacityProperty: true })),
					inside: cards.every((card) => card.getBoundingClientRect().right <= window.innerWidth),
					overflow: document.documentElement.scrollWidth <= window.innerWidth,
				};
			})()`);
		assert.deepEqual(layout, { visible: true, inside: true, overflow: true });
		assert.ok(
			await browser.evaluate(`!!document.querySelector('[data-session="${ALPHA}"] [data-session-role="smol"]')`),
			"the session's busiest role is drawn",
		);
		assert.ok(
			await browser.evaluate(`!!document.querySelector('[data-session="none"]')`),
			"a use recorded without a session is drawn",
		);
		await browser.screenshot(join(SHOTS, "roles-usage-phone.png"));
		assert.deepEqual(browser.errors, []);
	} finally {
		await opened.close(context);
	}
});
