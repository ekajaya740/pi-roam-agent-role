// The catalog and model routes: names shared by the server and the page, made by the plugin so both import them
// without a cycle.
import { rolePlugin } from "./plugin.ts";

/** Where the composer's Models hub reads the resolved catalog. */
export const CATALOG_PATH = rolePlugin.route("catalog");

/** Where the hub saves the model (and thinking level) a role routes to: `POST { name, model, thinkingLevel? }`. */
export const MODEL_PATH = rolePlugin.route("model");
