import type { ViewStateResult, WorkspaceLeaf } from "obsidian";
import { debounce, ItemView } from "obsidian";
import TreeViewComponent from "src/components/side_views/TreeView.svelte";
import { VIEW_IDS } from "src/const/views";
import type { BreadcrumbsSettings } from "src/interfaces/settings";
import type BreadcrumbsPlugin from "src/main";
import { BCEvent } from "src/main";
import type { ViewSettingsSlice } from "src/stores/use_view_settings.svelte";
import { mount, unmount } from "svelte";
import { panel_settings } from "./panel_settings";

export type TreePanelSettings = BreadcrumbsSettings["views"]["side"]["tree"];

/**
 * Each Tree view panel keeps its own settings in the workspace layout
 * (`getState`/`setState`), so several panels can show different trees side by
 * side (e.g. one for ancestors, one for descendants). The global Tree settings
 * are only the defaults for a new panel.
 */
export class TreeView extends ItemView {
	plugin: BreadcrumbsPlugin;
	component: ReturnType<typeof TreeViewComponent> | undefined;
	settings: TreePanelSettings;

	constructor(leaf: WorkspaceLeaf, plugin: BreadcrumbsPlugin) {
		super(leaf);
		this.plugin = plugin;
		this.settings = panel_settings(
			plugin.settings.views.side.tree,
			undefined,
		);
	}

	getViewType() {
		return VIEW_IDS.tree;
	}

	getDisplayText() {
		const groups = this.settings.field_group_labels.join(", ");
		return groups ? `Tree view (${groups})` : "Tree view";
	}

	icon = "tree-pine";

	getState(): Record<string, unknown> {
		return { ...super.getState(), settings: this.settings };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		this.settings = panel_settings(
			this.plugin.settings.views.side.tree,
			(state as { settings?: unknown } | null)?.settings,
		);
		await super.setState(state, result);
		await this.onOpen();
	}

	onload(): void {
		const redraw = debounce(() => {
			// Locked views already reflect the locked note reactively --
			// skip the destructive remount so expand/collapse state survives.
			if (this.settings.lock_view) return;
			void this.onOpen();
		}, 100);
		this.registerEvent(
			this.plugin.events.on(BCEvent.REDRAW_SIDE_VIEWS, redraw),
		);
	}

	async onOpen() {
		if (this.component) {
			const old = this.component;
			this.component = undefined;
			await unmount(old);
		}

		const container = this.containerEl.children[1];
		container.empty();

		// The panel's settings live on this view, not in plugin.settings, and
		// are saved with the workspace layout instead of data.json.
		const slice: ViewSettingsSlice<TreePanelSettings> = {
			label: "TreeView",
			read: () => this.settings,
			write: (_plugin, value) => {
				this.settings = value;
			},
			save: () => this.app.workspace.requestSaveLayout(),
		};

		this.component = mount(TreeViewComponent, {
			target: this.contentEl,
			props: { plugin: this.plugin, slice },
		});
	}

	async onClose() {
		if (this.component) {
			const old = this.component;
			this.component = undefined;
			await unmount(old);
		}
	}
}
