import { MarkdownView } from "obsidian";
import NoteGraph from "src/components/page_views/NoteGraph.svelte";
import type BreadcrumbsPlugin from "src/main";
import { mount, unmount } from "svelte";

/**
 * The graph under each note (`views.page.graph`): a frame docked at the
 * bottom of the note's pane, in both reading and editing mode. Redrawn
 * alongside the other page views (see `redraw_page_views`).
 */

interface Mounted {
	view: ReturnType<typeof mount>;
	el: HTMLElement;
	file_path: string;
	graph_version: number;
}

const mounted = new WeakMap<MarkdownView, Mounted>();

function remove(markdown_view: MarkdownView) {
	const existing = mounted.get(markdown_view);
	if (!existing) return;
	mounted.delete(markdown_view);
	void unmount(existing.view);
	existing.el.remove();
	markdown_view.contentEl.removeClass("BC-note-graph-host");
}

function markdown_views(plugin: BreadcrumbsPlugin) {
	return plugin.app.workspace
		.getLeavesOfType("markdown")
		.map((leaf) => leaf.view)
		.filter((view) => view instanceof MarkdownView);
}

export function cleanup_note_graphs(plugin: BreadcrumbsPlugin) {
	markdown_views(plugin).forEach(remove);
}

export function redraw_note_graphs(plugin: BreadcrumbsPlugin) {
	for (const markdown_view of markdown_views(plugin)) {
		if (!plugin.settings.views.page.graph.enabled) {
			remove(markdown_view);
			continue;
		}

		const file_path = markdown_view.file?.path ?? "";
		const graph_version = plugin.graph_version;

		// layout-change fires on every cursor move: keep what's there if
		// nothing it depends on changed.
		const existing = mounted.get(markdown_view);
		if (
			existing?.el.isConnected &&
			existing.file_path === file_path &&
			existing.graph_version === graph_version
		) {
			continue;
		}
		remove(markdown_view);

		// A frame docked at the bottom of the note's pane, below the (scrolling)
		// editor / reading view, so it stays visible in both modes.
		const host = markdown_view.contentEl;
		host.addClass("BC-note-graph-host");
		const el = host.createDiv({ cls: "BC-note-graph-container" });

		mounted.set(markdown_view, {
			view: mount(NoteGraph, {
				target: el,
				props: { plugin, file_path },
			}),
			el,
			file_path,
			graph_version,
		});
	}
}
