import type { BreadcrumbsSettings } from "src/interfaces/settings";
import { json_clone } from "src/utils/json_clone";

export type TreePanelSettings = BreadcrumbsSettings["views"]["side"]["tree"];

/**
 * The settings a Tree view panel starts with: the global Tree settings act as
 * defaults, overridden by whatever the panel saved in the workspace layout.
 * Keys missing from `saved` (e.g. panels saved before a new setting existed)
 * fall back to the defaults.
 */
export function tree_panel_settings(
	defaults: TreePanelSettings,
	saved: unknown,
): TreePanelSettings {
	const base = json_clone(defaults);
	if (!saved || typeof saved !== "object" || Array.isArray(saved))
		return base;
	return { ...base, ...json_clone(saved as Partial<TreePanelSettings>) };
}
