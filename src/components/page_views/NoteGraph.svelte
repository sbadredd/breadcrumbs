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
	import { tick, untrack } from "svelte";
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
	/** Parents/children shown per note before the rest fold into "+N more". */
	const MAX_GROUP = 5;
	/** Dot radii, matching the CSS sizes of `.BC-note-graph-dot`. */
	const DOT_RADIUS = 4;
	const ACTIVE_DOT_RADIUS = 6;
	/** The graph opens zoomed out to fit the frame, but no further than this. */
	const MIN_FIT_ZOOM = 0.6;
	/** Rows of notes the frame shows until you hover (or tap) it. */
	const COLLAPSED_ROWS = 3;
	const MIN_ZOOM = 0.3;
	const MAX_ZOOM = 3;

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

	/** Groups unfolded by clicking their "+N more" node (until the note changes). */
	let expanded = $state(new Set<string>());

	let neighbourhood = $derived(
		plugin.graph.has_node(file_path)
			? collect_neighbourhood(plugin.graph, file_path, {
					up_fields: fields_of(settings.up_group_labels),
					down_fields: fields_of(settings.down_group_labels),
					up_depth: settings.up_depth,
					down_depth: settings.down_depth,
					max_nodes: MAX_NODES,
					max_group: MAX_GROUP,
					expanded,
				})
			: undefined,
	);

	const display_of = (path: string) =>
		Paths.drop_ext(path).split("/").pop() ?? path;

	// --- Measure, then lay out ---------------------------------------------
	// Nodes are first rendered unplaced, styled by Supercharged Links (if
	// installed: it adds icons and colours), then measured, so the layout fits
	// their real size.
	let canvas: HTMLDivElement | undefined = $state();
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

	/**
	 * A line from the end of the parent's name to the child's dot (nodes are
	 * a dot followed by the name, left to right). If a cycle put the parent to
	 * the right, join the two dots instead.
	 */
	const edge_line = (from: string, to: string) => {
		const a = placed.get(from)!;
		const b = placed.get(to)!;
		const dot_x = (node: typeof a) =>
			node.x -
			node.width / 2 +
			(node.path === file_path ? ACTIVE_DOT_RADIUS : DOT_RADIUS);
		return {
			x1: a.x < b.x ? a.x + a.width / 2 : dot_x(a),
			y1: a.y,
			x2: dot_x(b),
			y2: b.y,
		};
	};

	// --- Frame height: drag the bottom edge ----------------------------------
	let resize: { y: number; height: number } | null = null;
	const on_resize_down = (e: PointerEvent) => {
		resize = { y: e.clientY, height: settings.frame_height };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	};
	const on_resize_move = (e: PointerEvent) => {
		if (!resize) return;
		settings.frame_height = Math.round(
			Math.min(800, Math.max(80, resize.height + e.clientY - resize.y)),
		);
	};

	// --- Pan & zoom --------------------------------------------------------
	// Drag the background or scroll to pan; pinch or Cmd/Ctrl + scroll to zoom.
	let viewport: HTMLDivElement | undefined = $state();
	let pan = $state({ x: 0, y: 0 });
	let zoom = $state(1);
	let drag: { x: number; y: number; pan_x: number; pan_y: number } | null =
		null;
	let dragging = $state(false);

	// The frame is only as tall as the graph (at the zoom it opened with),
	// up to the height the user dragged it to.
	let fit_zoom = $state(1);
	let frame_height = $derived(
		graph_layout
			? Math.min(
					settings.frame_height,
					Math.ceil(graph_layout.height * fit_zoom),
				)
			: settings.frame_height,
	);

	// --- Collapsed / expanded ------------------------------------------------
	// Collapsed, the frame shows a few rows around this note; hovering (or
	// tapping) expands it over the note's text, leaving the pointer collapses it.
	let frame: HTMLDivElement | undefined = $state();
	let is_open = $state(false);
	let animating = $state(false);
	let animating_timer: number | undefined;
	const set_open = (open: boolean) => {
		if (open === is_open) return;
		is_open = open;
		animating = true;
		window.clearTimeout(animating_timer);
		animating_timer = window.setTimeout(() => (animating = false), 200);
	};

	// Touch has no "leave": collapse on a tap outside the frame.
	$effect(() => {
		if (!is_open) return;
		const on_down = (e: PointerEvent) => {
			if (!frame?.contains(e.target as Node)) set_open(false);
		};
		document.addEventListener("pointerdown", on_down, true);
		return () => document.removeEventListener("pointerdown", on_down, true);
	});

	let collapsed_height = $derived.by(() => {
		const row = (sizes?.get(file_path)?.height ?? 22) + 2;
		return Math.min(
			frame_height,
			Math.ceil((COLLAPSED_ROWS * row + 12) * fit_zoom),
		);
	});

	// While collapsed, slide the graph up or down so this note sits in the
	// middle of the visible rows (without showing blank space past its ends).
	let shift_y = $derived.by(() => {
		const entry = graph_layout?.nodes[0];
		if (is_open || !graph_layout || !entry) return 0;
		const want = collapsed_height / 2 - (pan.y + entry.y * zoom);
		const lowest = collapsed_height - (pan.y + graph_layout.height * zoom);
		return Math.min(-pan.y, Math.max(lowest, want));
	});

	// At first, zoom out to fit (within reason) and show the whole graph, or
	// as much as fits around this note. After that (unfolding a group,
	// changing a depth) keep this note where it is on screen.
	let last_entry: { x: number; y: number } | null = null;
	$effect(() => {
		const l = graph_layout;
		const entry = l?.nodes[0];
		if (!l || !entry || !viewport) return;
		if (last_entry) {
			const z = untrack(() => zoom);
			const p = untrack(() => pan);
			pan = {
				x: p.x + (last_entry.x - entry.x) * z,
				y: p.y + (last_entry.y - entry.y) * z,
			};
		} else {
			const max_height = untrack(() => settings.frame_height);
			const width = viewport.clientWidth;
			const z = Math.max(
				MIN_FIT_ZOOM,
				Math.min(1, width / l.width, max_height / l.height),
			);
			const height = Math.min(max_height, Math.ceil(l.height * z));
			// Centre the graph along an axis where it fits; otherwise centre
			// this note, without leaving a blank margin.
			const place = (view: number, size: number, at: number) =>
				size <= view
					? (view - size) / 2
					: Math.min(0, Math.max(view - size, view / 2 - at));
			fit_zoom = z;
			zoom = z;
			pan = {
				x: place(width, l.width * z, entry.x * z),
				y: place(height, l.height * z, entry.y * z),
			};
		}
		last_entry = { x: entry.x, y: entry.y };
	});

	// Non-passive, so the wheel moves the graph instead of the page.
	$effect(() => {
		const el = viewport;
		if (!el) return;
		const on_wheel = (e: WheelEvent) => {
			const zooming = e.ctrlKey || e.metaKey;
			// Let the note scroll unless there's more graph to pan to.
			const l = graph_layout;
			const overflows =
				!!l &&
				(l.width * zoom > el.clientWidth + 1 ||
					l.height * zoom > el.clientHeight + 1);
			if (!zooming && !overflows) return;
			e.preventDefault();
			if (!zooming) {
				pan = { x: pan.x - e.deltaX, y: pan.y - e.deltaY };
				return;
			}
			const rect = el.getBoundingClientRect();
			const mx = e.clientX - rect.left;
			const my = e.clientY - rect.top;
			const next = Math.min(
				MAX_ZOOM,
				Math.max(MIN_ZOOM, zoom * Math.exp(-e.deltaY * 0.01)),
			);
			pan = {
				x: mx - ((mx - pan.x) * next) / zoom,
				y: my - ((my - pan.y) * next) / zoom,
			};
			zoom = next;
		};
		el.addEventListener("wheel", on_wheel, { passive: false });
		return () => el.removeEventListener("wheel", on_wheel);
	});

	const on_pointerdown = (e: PointerEvent) => {
		// Let clicks on notes through; only the background pans.
		if (
			e.button !== 0 ||
			(e.target as HTMLElement).closest(".BC-note-graph-node")
		)
			return;
		drag = { x: e.clientX, y: e.clientY, pan_x: pan.x, pan_y: pan.y };
		dragging = true;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	};
	const on_pointermove = (e: PointerEvent) => {
		if (!drag) return;
		pan = {
			x: drag.pan_x + e.clientX - drag.x,
			y: drag.pan_y + e.clientY - drag.y,
		};
	};
	const on_pointerup = () => {
		drag = null;
		dragging = false;
	};

	// --- Hover: highlight a note's links, fade the rest ---------------------
	let hovered: string | null = $state(null);
	let hovered_neighbours = $derived.by(() => {
		if (!hovered || !neighbourhood) return null;
		const set = new Set([hovered]);
		for (const { from, to } of neighbourhood.edges) {
			if (from === hovered) set.add(to);
			if (to === hovered) set.add(from);
		}
		return set;
	});
</script>

{#if neighbourhood && neighbourhood.nodes.length > 1}
	<div class="BC-note-graph-slot" style:height="{collapsed_height}px">
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="BC-note-graph"
			class:is-open={is_open}
			class:is-animating={animating}
			bind:this={frame}
			style:height="{is_open ? frame_height : collapsed_height}px"
			onpointerenter={(e) => e.pointerType === "mouse" && set_open(true)}
			onpointerleave={(e) => e.pointerType === "mouse" && set_open(false)}
			onpointerdown={() => set_open(true)}
		>
			<div class="BC-note-graph-controls">
				{#each [{ label: "Up", key: "up" }, { label: "Down", key: "down" }] as const as dir (dir.key)}
					<div class="BC-note-graph-control">
						<span>{dir.label}</span>
						{#if dir.key === "up"}
							<FieldGroupLabelsSelector
								cls="clickable-icon"
								edge_field_groups={plugin.settings
									.edge_field_groups}
								bind:field_group_labels={
									settings.up_group_labels
								}
							/>
						{:else}
							<FieldGroupLabelsSelector
								cls="clickable-icon"
								edge_field_groups={plugin.settings
									.edge_field_groups}
								bind:field_group_labels={
									settings.down_group_labels
								}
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

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="BC-note-graph-viewport"
				class:is-dragging={dragging}
				bind:this={viewport}
				onpointerdown={on_pointerdown}
				onpointermove={on_pointermove}
				onpointerup={on_pointerup}
				onpointercancel={on_pointerup}
			>
				<div
					class="BC-note-graph-canvas"
					bind:this={canvas}
					style:transform="translate({pan.x}px, {pan.y + shift_y}px)
					scale({zoom})"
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
							{#each neighbourhood.edges as edge (`${edge.from}\u0000${edge.to}`)}
								{@const line = edge_line(edge.from, edge.to)}
								<line
									class:is-highlighted={hovered ===
										edge.from || hovered === edge.to}
									class:is-faded={hovered_neighbours &&
										hovered !== edge.from &&
										hovered !== edge.to}
									{...line}
								/>
							{/each}
						</svg>
					{/if}

					{#each neighbourhood.nodes as path (path)}
						{@const node = placed.get(path)}
						{@const more = neighbourhood.more.get(path)}
						<div
							class="BC-note-graph-node"
							class:is-active={path === file_path}
							class:is-more={!!more}
							class:is-unplaced={!node}
							class:is-faded={hovered_neighbours &&
								!hovered_neighbours.has(path)}
							data-path={path}
							style:left={node
								? `${node.x - node.width / 2}px`
								: undefined}
							style:top={node
								? `${node.y - node.height / 2}px`
								: undefined}
							onmouseenter={() => (hovered = path)}
							onmouseleave={() => (hovered = null)}
						>
							<span class="BC-note-graph-dot"></span>
							{#if more}
								<button
									class="BC-note-graph-more"
									onclick={() =>
										(expanded = new Set([
											...expanded,
											more.group,
										]))}
								>
									+{more.count} more
								</button>
							{:else}
								<ObsidianLink
									{plugin}
									{path}
									display={display_of(path)}
									resolved={plugin.graph.get_node(path)
										?.resolved ?? true}
								/>
							{/if}
						</div>
					{/each}
				</div>
			</div>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="BC-note-graph-resize"
				aria-label="Drag to resize"
				onpointerdown={on_resize_down}
				onpointermove={on_resize_move}
				onpointerup={() => (resize = null)}
				onpointercancel={() => (resize = null)}
			></div>
		</div>
	</div>
{/if}
