<script lang="ts">
	import type BreadcrumbsPlugin from "src/main";
	import {
		omit_hidden_view_fields,
		resolve_field_group_labels,
	} from "src/utils/edge_fields";
	import {
		collect_neighbourhood,
		layout_neighbourhood,
	} from "src/graph/neighbourhood";
	import { Paths } from "src/utils/paths";
	import { useViewSettings } from "src/stores/use_view_settings.svelte";
	import { tick } from "svelte";
	import ObsidianLink from "../ObsidianLink.svelte";
	import FieldGroupLabelsSelector from "../selector/FieldGroupLabelsSelector.svelte";

	let {
		plugin,
		file_path,
	}: {
		plugin: BreadcrumbsPlugin;
		file_path: string;
	} = $props();

	/** Beyond this, the graph gets unreadable (and slow to lay out). */
	const MAX_NODES = 150;

	// svelte-ignore state_referenced_locally — `plugin` is a constant singleton per instance
	const settings = useViewSettings(plugin, {
		label: "NoteGraph",
		read: (p) => p.settings.views.page.graph,
		write: (p, v) => {
			p.settings.views.page.graph = v;
		},
	});

	const fields_of = (group_labels: string[]) =>
		omit_hidden_view_fields(
			plugin.settings.edge_fields,
			resolve_field_group_labels(
				plugin.settings.edge_field_groups,
				group_labels,
			),
		);

	let neighbourhood = $derived(
		plugin.graph.has_node(file_path)
			? collect_neighbourhood(plugin.graph, file_path, {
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

	// Nodes are first rendered unplaced, styled by Supercharged Links (if
	// installed: it adds icons and colours), then measured, so the layout fits
	// their real size.
	let canvas: HTMLDivElement | undefined = $state();
	let scroller: HTMLDivElement | undefined = $state();
	let sizes: Map<string, { width: number; height: number }> | undefined =
		$state();

	const style_with_supercharged_links = (el: HTMLElement) => {
		const sl = (
			plugin.app as unknown as {
				plugins: {
					plugins: Record<
						string,
						| {
								updateContainer?: (
									container: HTMLElement,
									plugin: unknown,
									selector: string,
								) => void;
						  }
						| undefined
					>;
				};
			}
		).plugins.plugins["supercharged-links-obsidian"];
		sl?.updateContainer?.(el, sl, "span.internal-link");
	};

	$effect(() => {
		if (!neighbourhood) return;
		sizes = undefined;
		void tick().then(() => {
			if (!canvas) return;
			style_with_supercharged_links(canvas);
			const measured = new Map<
				string,
				{ width: number; height: number }
			>();
			for (const el of canvas.querySelectorAll<HTMLElement>(
				".BC-note-graph-node",
			)) {
				measured.set(el.dataset.path!, {
					width: el.offsetWidth,
					height: el.offsetHeight,
				});
			}
			sizes = measured;
		});
	});

	let graph_layout = $derived(
		neighbourhood && sizes
			? layout_neighbourhood(
					neighbourhood,
					(path) => sizes!.get(path) ?? { width: 100, height: 28 },
				)
			: undefined,
	);
	let placed = $derived(
		new Map(graph_layout?.nodes.map((node) => [node.path, node])),
	);

	// Scroll so this note is centred whenever the graph changes.
	$effect(() => {
		const entry = graph_layout?.nodes[0];
		if (!entry || !scroller) return;
		void tick().then(() => {
			if (!scroller) return;
			scroller.scrollLeft = entry.x - scroller.clientWidth / 2;
			scroller.scrollTop = entry.y - scroller.clientHeight / 2;
		});
	});
</script>

{#if neighbourhood && neighbourhood.nodes.length > 1}
	<div class="BC-note-graph">
		<div class="BC-note-graph-controls">
			{#each [{ label: "Up", key: "up" }, { label: "Down", key: "down" }] as const as dir (dir.key)}
				<div class="BC-note-graph-control">
					<span>{dir.label}</span>
					{#if dir.key === "up"}
						<FieldGroupLabelsSelector
							cls="clickable-icon"
							edge_field_groups={plugin.settings
								.edge_field_groups}
							bind:field_group_labels={settings.up_group_labels}
						/>
					{:else}
						<FieldGroupLabelsSelector
							cls="clickable-icon"
							edge_field_groups={plugin.settings
								.edge_field_groups}
							bind:field_group_labels={settings.down_group_labels}
						/>
					{/if}
					<button
						class="clickable-icon"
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
					<span class="bc:font-mono"
						>{settings[`${dir.key}_depth`]}</span
					>
					<button
						class="clickable-icon"
						aria-label="More levels {dir.key}"
						onclick={() => (settings[`${dir.key}_depth`] += 1)}
					>
						+
					</button>
				</div>
			{/each}
			{#if neighbourhood.truncated}
				<span>Showing the first {MAX_NODES} notes.</span>
			{/if}
		</div>

		<div class="BC-note-graph-scroller" bind:this={scroller}>
			<div
				class="BC-note-graph-canvas"
				bind:this={canvas}
				style:width={graph_layout
					? `${graph_layout.width}px`
					: undefined}
				style:height={graph_layout
					? `${graph_layout.height}px`
					: undefined}
			>
				{#if graph_layout}
					<svg
						class="BC-note-graph-edges"
						width={graph_layout.width}
						height={graph_layout.height}
					>
						{#each graph_layout.edges as edge (`${edge.from}\u0000${edge.to}`)}
							<line
								x1={edge.x1}
								y1={edge.y1}
								x2={edge.x2}
								y2={edge.y2}
							/>
						{/each}
					</svg>
				{/if}

				{#each neighbourhood.nodes as path, i (path)}
					{@const node = placed.get(path)}
					<div
						class="BC-note-graph-node"
						class:is-active={i === 0}
						class:is-unplaced={!node}
						data-path={path}
						style:left={node
							? `${node.x - node.width / 2}px`
							: undefined}
						style:top={node
							? `${node.y - node.height / 2}px`
							: undefined}
					>
						<ObsidianLink
							{plugin}
							{path}
							display={display_of(path)}
							resolved={plugin.graph.get_node(path)?.resolved ??
								true}
						/>
					</div>
				{/each}
			</div>
		</div>
	</div>
{/if}
