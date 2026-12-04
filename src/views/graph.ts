import type { ViewStateResult, WorkspaceLeaf } from "obsidian";
import { debounce, ItemView } from "obsidian";
import GraphViewComponent from "src/components/side_views/GraphView.svelte";
import { VIEW_IDS } from "src/const/views";
import type BreadcrumbsPlugin from "src/main";
import { BCEvent } from "src/main";
import type { ViewSettingsSlice } from "src/stores/use_view_settings.svelte";
import { mount, unmount } from "svelte";
import { panel_settings } from "./panel_settings";

export interface GraphPanelSettings {
	/** Field groups followed upwards (drawn above the active note). */
	up_group_labels: string[];
	/** Field groups followed downwards (drawn below the active note). */
	down_group_labels: string[];
	up_depth: number;
	down_depth: number;
}

const DEFAULT_GRAPH_PANEL_SETTINGS: GraphPanelSettings = {
	up_group_labels: ["ups"],
	down_group_labels: ["downs"],
	up_depth: 3,
	down_depth: 1,
};

/**
 * A top-down graph around the active note: ancestors above, descendants
 * below. Like the Tree view, each panel keeps its own settings in the
 * workspace layout.
 */
export class GraphView extends ItemView {
	plugin: BreadcrumbsPlugin;
	component: ReturnType<typeof GraphViewComponent> | undefined;
	settings: GraphPanelSettings;

	constructor(leaf: WorkspaceLeaf, plugin: BreadcrumbsPlugin) {
		super(leaf);
		this.plugin = plugin;
		this.settings = panel_settings(DEFAULT_GRAPH_PANEL_SETTINGS, undefined);
	}

	getViewType() {
		return VIEW_IDS.graph;
	}

	getDisplayText() {
		return "Graph view";
	}

	icon = "network";

	getState(): Record<string, unknown> {
		return { ...super.getState(), settings: this.settings };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		this.settings = panel_settings(
			DEFAULT_GRAPH_PANEL_SETTINGS,
			(state as { settings?: unknown } | null)?.settings,
		);
		await super.setState(state, result);
		await this.onOpen();
	}

	onload(): void {
		// Redraw after a graph rebuild (the active note is tracked reactively).
		const redraw = debounce(() => void this.onOpen(), 100);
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

		this.contentEl.empty();

		const slice: ViewSettingsSlice<GraphPanelSettings> = {
			label: "GraphView",
			read: () => this.settings,
			write: (_plugin, value) => {
				this.settings = value;
			},
			save: () => this.app.workspace.requestSaveLayout(),
		};

		this.component = mount(GraphViewComponent, {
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
