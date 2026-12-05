import { Graph, layout } from "@dagrejs/dagre";
import type { NoteGraph } from "wasm/pkg/breadcrumbs_graph_wasm";

/**
 * The part of the graph the Graph view draws around one note: its ancestors
 * (following "up" fields) on one side and its descendants (following "down"
 * fields) on the other, each up to its own depth. Big groups of parents or
 * children are folded behind a "+N more" node.
 */
export interface Neighbourhood {
	/** Every node to draw (notes and "more" nodes), the entry note first. */
	nodes: string[];
	/** Edges oriented parent → child. */
	edges: { from: string; to: string }[];
	/** The "+N more" nodes, by node id. */
	more: Map<string, { group: string; count: number }>;
	/** True if `max_nodes` cut the neighbourhood short. */
	truncated: boolean;
}

export interface NeighbourhoodOptions {
	up_fields: string[];
	down_fields: string[];
	up_depth: number;
	down_depth: number;
	max_nodes: number;
	/** Show at most this many parents/children of a note before folding. */
	max_group: number;
	/** Groups (`"up:<path>"` / `"down:<path>"`) the user unfolded. */
	expanded: Set<string>;
}

/** Ids of "+N more" nodes start with this; no note path can (Obsidian
 *  doesn't allow ":" in file names). */
const MORE_PREFIX = "bc-more:";

export function collect_neighbourhood(
	graph: NoteGraph,
	entry: string,
	opts: NeighbourhoodOptions,
): Neighbourhood {
	const nodes = new Set<string>([entry]);
	const edge_keys = new Set<string>();
	const edges: Neighbourhood["edges"] = [];
	const more: Neighbourhood["more"] = new Map();
	let truncated = false;

	const add_edge = (node: string, other: string, upwards: boolean) => {
		const [from, to] = upwards ? [other, node] : [node, other];
		const key = `${from}\u0000${to}`;
		if (!edge_keys.has(key)) {
			edge_keys.add(key);
			edges.push({ from, to });
		}
	};

	// Breadth-first from the entry note along `fields`. Notes already drawn
	// (e.g. reached going up) are linked to but not expanded again, so the
	// down walk never wanders into an ancestor's other children.
	const walk = (fields: string[], depth: number, upwards: boolean) => {
		if (fields.length === 0) return;

		let frontier = [entry];
		for (let d = 0; d < depth && frontier.length > 0; d++) {
			const next: string[] = [];
			for (const node of frontier) {
				const targets = new Set<string>();
				for (const edge of graph
					.get_filtered_outgoing_edges(node, fields)
					.to_array()) {
					targets.add(edge.target_path(graph));
					edge.free();
				}
				targets.delete(node);

				let shown = [...targets];
				const group = `${upwards ? "up" : "down"}:${node}`;
				// Fold only when it hides at least two, so "+1 more" never shows.
				if (
					shown.length > opts.max_group + 1 &&
					!opts.expanded.has(group)
				) {
					const id = MORE_PREFIX + group;
					more.set(id, {
						group,
						count: shown.length - opts.max_group,
					});
					shown = shown.slice(0, opts.max_group);
					nodes.add(id);
					add_edge(node, id, upwards);
				}

				for (const target of shown) {
					if (!nodes.has(target)) {
						if (nodes.size >= opts.max_nodes) {
							truncated = true;
							continue;
						}
						nodes.add(target);
						next.push(target);
					}
					add_edge(node, target, upwards);
				}
			}
			frontier = next;
		}
	};

	walk(opts.up_fields, opts.up_depth, true);
	walk(opts.down_fields, opts.down_depth, false);

	return { nodes: [...nodes], edges, more, truncated };
}

export interface NeighbourhoodLayout {
	/** `x`/`y` are the node's centre. */
	nodes: {
		path: string;
		x: number;
		y: number;
		width: number;
		height: number;
	}[];
	width: number;
	height: number;
}

/**
 * Left-to-right layered layout (via dagre), parents left of children, each
 * level a left-aligned column. Only node positions are used: the view draws
 * its own straight edges.
 */
export function layout_neighbourhood(
	neighbourhood: Neighbourhood,
	size_of: (path: string) => { width: number; height: number },
): NeighbourhoodLayout {
	const g = new Graph();
	g.setGraph({
		rankdir: "LR",
		nodesep: 6,
		ranksep: 40,
		marginx: 24,
		marginy: 16,
	});
	g.setDefaultEdgeLabel(() => ({}));

	for (const path of neighbourhood.nodes) g.setNode(path, size_of(path));
	for (const { from, to } of neighbourhood.edges) g.setEdge(from, to);

	layout(g);

	const nodes = neighbourhood.nodes.map((path) => {
		const n = g.node(path) as {
			x: number;
			y: number;
			width: number;
			height: number;
		};
		return { path, x: n.x, y: n.y, width: n.width, height: n.height };
	});

	// dagre centres each node in its column (all share the column's centre
	// x); move them to the column's left edge instead.
	const column_width = new Map<number, number>();
	for (const n of nodes) {
		const col = Math.round(n.x);
		column_width.set(col, Math.max(column_width.get(col) ?? 0, n.width));
	}
	for (const n of nodes) {
		const col = Math.round(n.x);
		n.x = col - column_width.get(col)! / 2 + n.width / 2;
	}

	const graph_label = g.graph() as { width?: number; height?: number };
	return {
		nodes,
		width: graph_label.width ?? 0,
		height: graph_label.height ?? 0,
	};
}
