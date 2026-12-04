import { Graph, layout } from "@dagrejs/dagre";
import type { NoteGraph } from "wasm/pkg/breadcrumbs_graph_wasm";

/**
 * The part of the graph the Graph view draws around one note: its ancestors
 * (following "up" fields) above it and its descendants (following "down"
 * fields) below it, each up to its own depth.
 */
export interface Neighbourhood {
	/** Every note to draw, the entry note first. */
	nodes: string[];
	/** Edges drawn top to bottom: `from` is the parent, `to` the child. */
	edges: { from: string; to: string }[];
	/** True if `max_nodes` cut the neighbourhood short. */
	truncated: boolean;
}

export interface NeighbourhoodOptions {
	up_fields: string[];
	down_fields: string[];
	up_depth: number;
	down_depth: number;
	max_nodes: number;
}

export function collect_neighbourhood(
	graph: NoteGraph,
	entry: string,
	opts: NeighbourhoodOptions,
): Neighbourhood {
	const nodes = new Set<string>([entry]);
	const edge_keys = new Set<string>();
	const edges: Neighbourhood["edges"] = [];
	let truncated = false;

	// Breadth-first from the entry note along `fields`. Notes already drawn
	// (e.g. reached going up) are linked to but not expanded again, so the
	// down walk never wanders into an ancestor's other children.
	const walk = (fields: string[], depth: number, upwards: boolean) => {
		if (fields.length === 0) return;

		let frontier = [entry];
		for (let d = 0; d < depth && frontier.length > 0; d++) {
			const next: string[] = [];
			for (const node of frontier) {
				for (const edge of graph
					.get_filtered_outgoing_edges(node, fields)
					.to_array()) {
					const target = edge.target_path(graph);
					edge.free();
					if (target === node) continue;

					if (!nodes.has(target)) {
						if (nodes.size >= opts.max_nodes) {
							truncated = true;
							continue;
						}
						nodes.add(target);
						next.push(target);
					}

					const [from, to] = upwards
						? [target, node]
						: [node, target];
					const key = `${from}\u0000${to}`;
					if (!edge_keys.has(key)) {
						edge_keys.add(key);
						edges.push({ from, to });
					}
				}
			}
			frontier = next;
		}
	};

	walk(opts.up_fields, opts.up_depth, true);
	walk(opts.down_fields, opts.down_depth, false);

	return { nodes: [...nodes], edges, truncated };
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
	/** A straight line from (x1, y1) on `from` to (x2, y2) on `to`. */
	edges: {
		from: string;
		to: string;
		x1: number;
		y1: number;
		x2: number;
		y2: number;
	}[];
	width: number;
	height: number;
}

/** Top-down layered layout (via dagre), parents above children. */
export function layout_neighbourhood(
	neighbourhood: Neighbourhood,
	size_of: (path: string) => { width: number; height: number },
): NeighbourhoodLayout {
	const g = new Graph();
	g.setGraph({
		rankdir: "TB",
		nodesep: 24,
		ranksep: 56,
		marginx: 32,
		marginy: 32,
	});
	g.setDefaultEdgeLabel(() => ({}));

	for (const path of neighbourhood.nodes) g.setNode(path, size_of(path));
	for (const { from, to } of neighbourhood.edges) g.setEdge(from, to);

	layout(g);

	const graph_label = g.graph() as { width?: number; height?: number };
	return {
		nodes: neighbourhood.nodes.map((path) => {
			const n = g.node(path) as {
				x: number;
				y: number;
				width: number;
				height: number;
			};
			return { path, x: n.x, y: n.y, width: n.width, height: n.height };
		}),
		// Straight lines between the facing sides of the two nodes (dagre's own
		// edge routes bend; we only use it to place the nodes).
		edges: neighbourhood.edges.map(({ from, to }) => {
			const a = g.node(from) as { x: number; y: number; height: number };
			const b = g.node(to) as { x: number; y: number; height: number };
			const down = a.y <= b.y ? 1 : -1;
			return {
				from,
				to,
				x1: a.x,
				y1: a.y + (down * a.height) / 2,
				x2: b.x,
				y2: b.y - (down * b.height) / 2,
			};
		}),
		width: graph_label.width ?? 0,
		height: graph_label.height ?? 0,
	};
}
