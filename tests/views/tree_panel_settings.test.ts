import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "src/const/settings";
import { tree_panel_settings } from "src/views/tree_panel_settings";

const defaults = DEFAULT_SETTINGS.views.side.tree;

describe("tree_panel_settings", () => {
	it("starts a new panel from the global defaults", () => {
		expect(tree_panel_settings(defaults, undefined)).toEqual(defaults);
	});

	it("does not share objects with the defaults", () => {
		const s = tree_panel_settings(defaults, undefined);
		s.field_group_labels.push("extra");
		expect(defaults.field_group_labels).not.toContain("extra");
	});

	it("restores what the panel saved, over the defaults", () => {
		const s = tree_panel_settings(defaults, {
			field_group_labels: ["ups"],
			find_root: false,
			default_depth: 3,
		});
		expect(s.field_group_labels).toEqual(["ups"]);
		expect(s.find_root).toBe(false);
		expect(s.default_depth).toBe(3);
		// Keys the panel never saved fall back to the defaults.
		expect(s.edge_sort_id).toEqual(defaults.edge_sort_id);
	});

	it("ignores saved state that isn't an object", () => {
		expect(tree_panel_settings(defaults, null)).toEqual(defaults);
		expect(tree_panel_settings(defaults, "x")).toEqual(defaults);
		expect(tree_panel_settings(defaults, [1])).toEqual(defaults);
	});
});
