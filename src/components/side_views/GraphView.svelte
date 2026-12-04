<script lang="ts">
	import type BreadcrumbsPlugin from "src/main";
	import { active_file_store } from "src/stores/active_file";
	import {
		omit_hidden_view_fields,
		resolve_field_group_labels,
	} from "src/utils/edge_fields";
	import {
		collect_neighbourhood,
		layout_neighbourhood,
	} from "src/graph/neighbourhood";
	import { Paths } from "src/utils/paths";
	import {
		useViewSettings,
		type ViewSettingsSlice,
	} from "src/stores/use_view_settings.svelte";
	import type { GraphPanelSettings } from "src/views/graph";
	import { tick } from "svelte";
	import ObsidianLink from "../ObsidianLink.svelte";
	import RebuildGraphButton from "../button/RebuildGraphButton.svelte";
	import FieldGroupLabelsSelector from "../selector/FieldGroupLabelsSelector.svelte";

	let {
		plugin,
		slice,
	}: {
		plugin: BreadcrumbsPlugin;
		/** Where this panel's settings live (see `src/views/graph.ts`). */
		slice: ViewSettingsSlice<GraphPanelSettings>;
	} = $props();

	/** Beyond this, the graph gets unreadable (and slow to lay out). */
	const MAX_NODES = 150;
	const NODE_PADDING_X = 10;
	const NODE_HEIGHT = 28;

	// svelte-ignore state_referenced_locally — `plugin` and `slice` are constant per instance
	const settings = useViewSettings(plugin, slice);

	const fields_of = (group_labels: string[]) =>
		omit_hidden_view_fields(
			plugin.settings.edge_fields,
			resolve_field_group_labels(
				plugin.settings.edge_field_groups,
				group_labels,
			),
		);

	let active_path = $derived($active_file_store?.path);

	let neighbourhood = $derived(
		active_path && plugin.graph.has_node(active_path)
			? collect_neighbourhood(plugin.graph, active_path, {
					up_fields: fields_of(settings.up_group_labels),
					down_fields: fields_of(settings.down_group_labels),
					up_depth: settings.up_depth,
					down_depth: settings.down_depth,
					max_nodes: MAX_NODES,
				})
			: undefined,
	);

	const display_of = (path: string) =>
		Paths.drop_ext(path).split("/").pop() ?? path;

	// Nodes are sized from their text, measured in the scroller's own font.
	let scroller: HTMLDivElement | undefined = $state();
	let graph_layout = $derived.by(() => {
		if (!neighbourhood || !scroller) return undefined;

		const ctx = document.createElement("canvas").getContext("2d")!;
		ctx.font = getComputedStyle(scroller).font;

		return layout_neighbourhood(neighbourhood, (path) => ({
			width: ctx.measureText(display_of(path)).width + 2 * NODE_PADDING_X,
			height: NODE_HEIGHT,
		}));
	});

	// Scroll so the active note is centred whenever the graph changes.
	$effect(() => {
		const entry = graph_layout?.nodes[0];
		if (!entry || !scroller) return;
		void tick().then(() => {
			if (!scroller) return;
			scroller.scrollLeft = entry.x - scroller.clientWidth / 2;
			scroller.scrollTop = entry.y - scroller.clientHeight / 2;
		});
	});

	const points_attr = (points: { x: number; y: number }[]) =>
		points.map((p) => `${p.x},${p.y}`).join(" ");
</script>

<div class="markdown-rendered BC-graph-view">
	<div class="nav-header">
		<div class="nav-buttons-container">
			<RebuildGraphButton
				cls="clickable-icon nav-action-button"
				{plugin}
			/>

			{#each [{ label: "Up", key: "up" }, { label: "Down", key: "down" }] as const as dir (dir.key)}
				<div class="BC-graph-view-control">
					<span class="BC-graph-view-control-label">{dir.label}</span>
					{#if dir.key === "up"}
						<FieldGroupLabelsSelector
							cls="clickable-icon nav-action-button"
							edge_field_groups={plugin.settings
								.edge_field_groups}
							bind:field_group_labels={settings.up_group_labels}
						/>
					{:else}
						<FieldGroupLabelsSelector
							cls="clickable-icon nav-action-button"
							edge_field_groups={plugin.settings
								.edge_field_groups}
							bind:field_group_labels={settings.down_group_labels}
						/>
					{/if}
					<button
						class="clickable-icon nav-action-button"
						aria-label="Fewer levels {dir.key}"
						disabled={settings[`${dir.key}_depth`] <= 0}
						onclick={() =>
							(settings[`${dir.key}_depth`] = Math.max(
								0,
								settings[`${dir.key}_depth`] - 1,
							))}
					>
						-
					</button>
					<span class="bc:font-mono bc:text-sm"
						>{settings[`${dir.key}_depth`]}</span
					>
					<button
						class="clickable-icon nav-action-button"
						aria-label="More levels {dir.key}"
						onclick={() => (settings[`${dir.key}_depth`] += 1)}
					>
						+
					</button>
				</div>
			{/each}
		</div>
	</div>

	{#if neighbourhood?.truncated}
		<div class="BC-graph-view-notice">
			Showing the first {MAX_NODES} notes. Lower a depth to see the rest.
		</div>
	{/if}

	<div class="BC-graph-view-scroller" bind:this={scroller}>
		{#if graph_layout}
			<div
				class="BC-graph-view-canvas"
				style:width="{graph_layout.width}px"
				style:height="{graph_layout.height}px"
			>
				<svg
					class="BC-graph-view-edges"
					width={graph_layout.width}
					height={graph_layout.height}
				>
					{#each graph_layout.edges as edge (`${edge.from}\u0000${edge.to}`)}
						<polyline points={points_attr(edge.points)} />
					{/each}
				</svg>

				{#each graph_layout.nodes as node, i (node.path)}
					<div
						class="BC-graph-view-node"
						class:is-active={i === 0}
						style:left="{node.x - node.width / 2}px"
						style:top="{node.y - node.height / 2}px"
						style:width="{node.width}px"
						style:height="{node.height}px"
					>
						<ObsidianLink
							{plugin}
							path={node.path}
							display={display_of(node.path)}
							resolved={plugin.graph.get_node(node.path)
								?.resolved ?? true}
						/>
					</div>
				{/each}
			</div>
		{:else}
			<div class="search-empty-state">
				{active_path
					? "This note has no ups or downs"
					: "Open a note to see its graph"}
			</div>
		{/if}
	</div>
</div>
