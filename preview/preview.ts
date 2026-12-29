/** Preview harness: runs the real engine on a snapshot of the vault, with a panel for trying settings and changes. */
import {
	Constellation,
	DEFAULT_SETTINGS,
	SETTING_SPECS,
	formatSetting,
	sanitizeSettings,
	type ConstellationSettings,
	type GraphInput,
	type NoteInput,
	type SavedLayout,
} from "../src/engine/index.ts";

const find = (id: string) => document.getElementById(id)!;
const snapshot = JSON.parse(find("data").textContent!) as { name: string; graph: GraphInput };

const SETTINGS_KEY = "constellation-preview-settings";
const LAYOUT_KEY = "constellation-preview-orbits";
const read = (key: string): unknown => {
	try {
		return JSON.parse(localStorage.getItem(key) ?? "null");
	} catch {
		return null;
	}
};
const write = (key: string, value: unknown) => {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// Storage can be off for local files. The preview works without it.
	}
};

let settings = sanitizeSettings(read(SETTINGS_KEY));
let graph: GraphInput = structuredClone(snapshot.graph);
let stress = false;
let map = open(read(LAYOUT_KEY) as SavedLayout | null);

function open(layout: SavedLayout | null): Constellation {
	const next = new Constellation(find("map"), {
		settings,
		rootName: snapshot.name,
		layout,
		onOpen: (id) => announce(`Would open ${id.split("/").pop()!.replace(/\.md$/, "")}`),
		onSettled: () => {
			if (!stress) write(LAYOUT_KEY, map.saveLayout());
		},
	});
	next.setGraph(graph);
	return next;
}

let announceTimer = 0;
function announce(text: string): void {
	find("opened").textContent = text;
	find("opened").classList.add("on");
	clearTimeout(announceTimer);
	announceTimer = window.setTimeout(() => find("opened").classList.remove("on"), 1800);
}

/** A made-up vault with folders of very different sizes, to test the map at scale. */
function bigVault(count: number): GraphInput {
	const shares = [0.3, 0.19, 0.14, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03, 0.01];
	const notes: NoteInput[] = [];
	shares.forEach((share, f) => {
		for (let i = 0; i < count * share; i++) {
			const group = f === shares.length - 1 ? "" : `Folder ${f + 1}`;
			const title = `Note ${f + 1}.${i + 1}`;
			const subgroup = i % 3 ? "" : `Sub ${i % 4}`;
			notes.push({ id: `${group}/${title}.md`, title, group, subgroup, words: Math.round(Math.exp(3.5 + Math.random() * 4)) });
		}
	});
	const links = notes.flatMap((note, i) =>
		Array.from({ length: 3 }, (): [string, string] => {
			const near = Math.random() < 0.8 ? i + Math.round((Math.random() - 0.5) * 60) : Math.floor(Math.random() * notes.length);
			return [note.id, notes[Math.max(0, Math.min(notes.length - 1, near))]!.id];
		}),
	);
	return { notes, links };
}

const random = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
let added = 0;
const actions: Record<string, () => void> = {
	"Add a note": () => {
		const from = random(graph.notes);
		const title = `New note ${++added}`;
		const note = { ...from, id: `${from.group}/${title}.md`, title, words: 40 + Math.round(Math.random() * 900) };
		graph = { notes: [...graph.notes, note], links: [...graph.links, [note.id, from.id]] };
		announce(`Added to ${note.group || snapshot.name}`);
	},
	"Write more": () => {
		const target = random(graph.notes);
		graph = { ...graph, notes: graph.notes.map((n) => (n === target ? { ...n, words: n.words + 1200 } : n)) };
		announce(`${target.title} gained 1,200 words`);
	},
	"Delete a note": () => {
		const target = random(graph.notes);
		graph = { ...graph, notes: graph.notes.filter((n) => n !== target) };
		announce(`Removed ${target.title}`);
	},
	"5,000 notes": () => {
		stress = !stress;
		graph = stress ? bigVault(5000) : structuredClone(snapshot.graph);
		map.destroy();
		map = open(null);
	},
	"Fresh layout": () => {
		map.destroy();
		map = open(null);
	},
	"Reset settings": () => {
		change({ ...DEFAULT_SETTINGS });
		buildPanel();
	},
};

function change(next: Partial<ConstellationSettings>): void {
	settings = sanitizeSettings({ ...settings, ...next });
	write(SETTINGS_KEY, settings);
	map.setSettings(settings);
}

function buildPanel(): void {
	const panel = find("panel");
	panel.replaceChildren();
	for (const spec of SETTING_SPECS) {
		const label = document.createElement("label");
		const value = document.createElement("span");
		value.textContent = formatSetting(spec, settings[spec.key]);
		label.append(spec.name, value);
		label.htmlFor = `set-${spec.key}`;
		const input = document.createElement("input");
		Object.assign(input, { id: label.htmlFor, type: "range", min: spec.min, max: spec.max, step: spec.step, value: settings[spec.key], title: spec.desc });
		input.oninput = () => {
			change({ [spec.key]: Number(input.value) });
			value.textContent = formatSetting(spec, settings[spec.key]);
		};
		panel.append(label, input);
	}
	const row = document.createElement("div");
	row.className = "row";
	for (const [name, run] of Object.entries(actions)) {
		const button = document.createElement("button");
		button.textContent = name;
		button.onclick = () => {
			run();
			map.setGraph(graph);
		};
		row.append(button);
	}
	const stats = document.createElement("div");
	stats.id = "stats";
	panel.append(row, stats);
}

buildPanel();
window.addEventListener("keydown", (event) => {
	if (event.key.toLowerCase() !== "t" || event.ctrlKey || event.metaKey || event.altKey) return;
	find("panel").hidden = !find("panel").hidden;
	find("hint").classList.remove("on");
});
window.setTimeout(() => find("hint").classList.add("on"), 1800);
window.setTimeout(() => find("hint").classList.remove("on"), 9000);

let frames = 0;
let since = performance.now();
const count = () => {
	frames++;
	requestAnimationFrame(count);
};
count();
window.setInterval(() => {
	const now = performance.now();
	const fps = Math.round((frames * 1000) / (now - since));
	frames = 0;
	since = now;
	const { dots, frameCost } = map.inspect();
	if (!find("panel").hidden) find("stats").textContent = `${dots.length.toLocaleString()} notes · ${fps} fps · ${frameCost.toFixed(1)} ms per frame`;
}, 500);

// For automated testing.
Object.assign(window, { preview: { get map() { return map; }, get graph() { return graph; }, actions, change, bigVault } });
