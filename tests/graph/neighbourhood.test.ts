import {
	collect_neighbourhood,
	layout_neighbourhood,
} from "src/graph/neighbourhood";
import { beforeEach, describe, expect, it } from "vitest";
import init, {
	create_graph,
	GCEdgeData,
	GCNodeData,
	NoteGraph,
} from "wasm/pkg/breadcrumbs_graph_wasm";
import fs from "node:fs/promises";

beforeEach(async () => {
	const wasmSource = await fs.readFile(
		"wasm/pkg/breadcrumbs_graph_wasm_bg.wasm",
	);
	// @ts-ignore TS2345
	const wasmModule = await WebAssembly.compile(wasmSource);
	await init(wasmModule);
});

function graph_of(edges: [string, string, string][]): NoteGraph {
	const paths = new Set<string>();
	for (const [from, to] of edges) {
		paths.add(from);
		paths.add(to);
	}
	const nodes = [...paths].map(
		(p) => new GCNodeData(p, [], true, false, false),
	);
	const gc_edges = edges.map(
		([from, to, field]) => new GCEdgeData(from, to, field, ""),
	);
	const graph = create_graph();
	graph.build_graph(nodes, gc_edges, []);
	return graph;
}

// logic   mathematics
//     \   /
//  mathematical logic     theory of computation
//              \           /
//          formal language theory      NLP
//                       \             /
//                     autoformalization
//                        /        \
//                      lean      isabelle  (children)
const EDGES: [string, string, string][] = [
	["autoformalization.md", "formal language theory.md", "up"],
	["autoformalization.md", "NLP.md", "up"],
	["formal language theory.md", "mathematical logic.md", "up"],
	["formal language theory.md", "theory of computation.md", "up"],
	["mathematical logic.md", "logic.md", "up"],
	["mathematical logic.md", "mathematics.md", "up"],
	["autoformalization.md", "lean.md", "down"],
	["autoformalization.md", "isabelle.md", "down"],
	// A sibling, reachable only by going up then down: must not be drawn.
	["NLP.md", "machine translation.md", "down"],
];

const OPTS = {
	up_fields: ["up"],
	down_fields: ["down"],
	up_depth: 5,
	down_depth: 5,
	max_nodes: 100,
	max_group: 5,
	expanded: new Set<string>(),
};

describe("collect_neighbourhood", () => {
	it("collects ancestors and descendants, entry first", () => {
		const n = collect_neighbourhood(
			graph_of(EDGES),
			"autoformalization.md",
			OPTS,
		);

		expect(n.nodes[0]).toBe("autoformalization.md");
		expect(new Set(n.nodes)).toEqual(
			new Set([
				"autoformalization.md",
				"formal language theory.md",
				"NLP.md",
				"mathematical logic.md",
				"theory of computation.md",
				"logic.md",
				"mathematics.md",
				"lean.md",
				"isabelle.md",
			]),
		);
		expect(n.truncated).toBe(false);
	});

	it("orients every edge parent → child", () => {
		const n = collect_neighbourhood(
			graph_of(EDGES),
			"autoformalization.md",
			OPTS,
		);

		expect(n.edges).toContainEqual({
			from: "formal language theory.md",
			to: "autoformalization.md",
		});
		expect(n.edges).toContainEqual({
			from: "autoformalization.md",
			to: "lean.md",
		});
		expect(n.edges).toHaveLength(8);
	});

	it("respects each direction's depth", () => {
		const n = collect_neighbourhood(
			graph_of(EDGES),
			"autoformalization.md",
			{ ...OPTS, up_depth: 1, down_depth: 0 },
		);

		expect(new Set(n.nodes)).toEqual(
			new Set([
				"autoformalization.md",
				"formal language theory.md",
				"NLP.md",
			]),
		);
	});

	it("stops at max_nodes and says so", () => {
		const n = collect_neighbourhood(
			graph_of(EDGES),
			"autoformalization.md",
			{ ...OPTS, max_nodes: 3 },
		);

		expect(n.nodes).toHaveLength(3);
		expect(n.truncated).toBe(true);
	});

	it("survives cycles", () => {
		const n = collect_neighbourhood(
			graph_of([
				["a.md", "b.md", "up"],
				["b.md", "a.md", "up"],
			]),
			"a.md",
			OPTS,
		);

		expect(n.nodes).toEqual(["a.md", "b.md"]);
	});

	it("folds a big group behind a '+N more' node, until expanded", () => {
		const kids = [1, 2, 3, 4].map(
			(i) =>
				["topic.md", `kid${i}.md`, "down"] as [string, string, string],
		);
		const graph = graph_of(kids);

		const folded = collect_neighbourhood(graph, "topic.md", {
			...OPTS,
			max_group: 2,
		});
		const more_id = [...folded.more.keys()][0];
		expect(folded.more.get(more_id)).toEqual({
			group: "down:topic.md",
			count: 2,
		});
		expect(folded.nodes).toHaveLength(4); // topic, 2 kids, "+2 more"
		expect(folded.edges).toContainEqual({ from: "topic.md", to: more_id });

		const expanded = collect_neighbourhood(graph, "topic.md", {
			...OPTS,
			max_group: 2,
			expanded: new Set(["down:topic.md"]),
		});
		expect(expanded.more.size).toBe(0);
		expect(expanded.nodes).toHaveLength(5);
	});

	it("never folds just one note", () => {
		const kids = [1, 2, 3].map(
			(i) =>
				["topic.md", `kid${i}.md`, "down"] as [string, string, string],
		);
		const n = collect_neighbourhood(graph_of(kids), "topic.md", {
			...OPTS,
			max_group: 2,
		});
		expect(n.more.size).toBe(0);
		expect(n.nodes).toHaveLength(4);
	});
});

describe("layout_neighbourhood", () => {
	it("places parents left and children right of the entry note", () => {
		const n = collect_neighbourhood(
			graph_of(EDGES),
			"autoformalization.md",
			OPTS,
		);
		const l = layout_neighbourhood(n, () => ({ width: 100, height: 28 }));
		const x = (path: string) => l.nodes.find((n) => n.path === path)!.x;

		expect(x("formal language theory.md")).toBeLessThan(
			x("autoformalization.md"),
		);
		expect(x("logic.md")).toBeLessThan(x("mathematical logic.md"));
		expect(x("lean.md")).toBeGreaterThan(x("autoformalization.md"));
		// Each column is left-aligned, whatever the node widths.
		const wide = layout_neighbourhood(n, (path) => ({
			width: path.length * 10,
			height: 28,
		}));
		const left = (path: string) => {
			const node = wide.nodes.find((n) => n.path === path)!;
			return node.x - node.width / 2;
		};
		expect(left("formal language theory.md")).toBeCloseTo(left("NLP.md"));
		expect(left("lean.md")).toBeCloseTo(left("isabelle.md"));

		expect(l.width).toBeGreaterThan(0);
		expect(l.height).toBeGreaterThan(0);
	});
});
