import { json_clone } from "src/utils/json_clone";

/**
 * The settings a side panel (Tree view, Graph view) starts with: `defaults`,
 * overridden by whatever the panel saved in the workspace layout. Keys missing
 * from `saved` (e.g. panels saved before a new setting existed) fall back to
 * the defaults.
 */
export function panel_settings<T extends object>(
	defaults: T,
	saved: unknown,
): T {
	const base = json_clone(defaults);
	if (!saved || typeof saved !== "object" || Array.isArray(saved))
		return base;
	return { ...base, ...json_clone(saved as Partial<T>) };
}
