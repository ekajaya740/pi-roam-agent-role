// The role app and its catalog route: names shared by the server and the page, made by the plugin so both import
// them without a cycle.
import { rolePlugin } from "./plugin.ts";

/** The Roles app. */
export const RoleApp = rolePlugin.app("app");

/** Where the page reads the resolved catalog and writes the disabled list. */
export const CATALOG_PATH = rolePlugin.route("catalog");
export const TOGGLE_PATH = rolePlugin.route("toggle");

/** Where the page picks the model (and thinking level) a role routes to: `POST { name, model, thinkingLevel? }`. */
export const MODEL_PATH = rolePlugin.route("model");

/** Where the page reads the role usage statistics and records one use. */
export const STATS_PATH = rolePlugin.route("stats");
