import type BreadcrumbsPlugin from "src/main";
import { new_setting } from "src/utils/settings";
import { redraw_page_views } from "src/views/page";

export const _add_settings_page_views = (
	plugin: BreadcrumbsPlugin,
	container_el: HTMLElement,
) => {
	new_setting(container_el, {
		name: "Sticky",
		desc: "Keep the page views pinned to the top of the note as you scroll",
		toggle: {
			value: plugin.settings.views.page.all.sticky,
			cb: async (value) => {
				plugin.settings.views.page.all.sticky = value;

				await plugin.commitSettings("none");
				redraw_page_views(plugin);
			},
		},
	});

	new_setting(container_el, {
		name: "Graph above the note",
		desc: "Show a left-to-right graph at the top of the note: ancestors left of it, descendants right. It shows a few rows and expands while you hover it.",
		toggle: {
			value: plugin.settings.views.page.graph.enabled,
			cb: async (value) => {
				plugin.settings.views.page.graph.enabled = value;

				await plugin.commitSettings("none");
				redraw_page_views(plugin);
			},
		},
	});
};
