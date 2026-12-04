import { MarkdownView } from "obsidian";
import NoteGraph from "src/components/page_views/NoteGraph.svelte";
import { log } from "src/logger";
import type BreadcrumbsPlugin from "src/main";
import { mount, unmount } from "svelte";

/**
 * The graph below each note (`views.page.graph`): mounted after the note's
 * content, in both reading and editing mode. Redrawn alongside the other page
 * views (see `redraw_page_views`).
 */

interface Mounted {
	view: ReturnType<typeof mount>;
	el: HTMLElement;
	mode: string;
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

		const mode = markdown_view.getMode();
		const file_path = markdown_view.file?.path ?? "";
		const graph_version = plugin.graph_version;

		// layout-change fires on every cursor move: keep what's there if
		// nothing it depends on changed.
		const existing = mounted.get(markdown_view);
		if (
			existing?.el.isConnected &&
			existing.mode === mode &&
			existing.file_path === file_path &&
			existing.graph_version === graph_version
		) {
			continue;
		}
		remove(markdown_view);

		// Right after the note's content: reading mode puts it after the
		// preview sizer (never inside: Obsidian rebuilds the sizer's children,
		// #791); editing mode after the editor content, before embedded backlinks.
		const container = markdown_view.containerEl;
		const anchor =
			mode === "preview"
				? container.querySelector(
						".markdown-reading-view > .markdown-preview-view > .markdown-preview-sizer",
					)
				: container.querySelector(".cm-sizer > .cm-contentContainer");
		if (!anchor?.parentElement) {
			log.debug(`redraw_note_graphs > no anchor (mode=${mode})`);
			continue;
		}

		const el = createDiv({ cls: "BC-note-graph-container" });
		anchor.parentElement.insertBefore(el, anchor.nextSibling);

		mounted.set(markdown_view, {
			view: mount(NoteGraph, {
				target: el,
				props: { plugin, file_path },
			}),
			el,
			mode,
			file_path,
			graph_version,
		});
	}
}
