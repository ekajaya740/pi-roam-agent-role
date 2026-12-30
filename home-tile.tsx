// The Roles tile on Home, after Coding: it opens the Roles page (the role catalog, its toggles and the usage
// statistics).
import { homePath, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { RoleApp } from "./contract.ts";
import { messages } from "./messages.ts";

/** Three routing slots on the brand's pixel grid: a bullet and its model on each row. */
const ROLES: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 0, "coral"],
		[0, 2, "blue"],
		[0, 3, "blue"],
		[0, 4, "blue"],
		[2, 0, "yellow"],
		[2, 2, "yellow"],
		[2, 3, "yellow"],
		[4, 0, "cyan"],
		[4, 2, "cyan"],
		[4, 3, "cyan"],
		[4, 4, "cyan"],
	],
};

/** Tells Home the tile before the page paints, and draws nothing itself. */
export function RolesTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const title = t("app");
	useLayoutEffect(() => {
		onTile({ title, glyph: ROLES, path: homePath([], RoleApp) });
	}, [onTile, title]);
	return null;
}
