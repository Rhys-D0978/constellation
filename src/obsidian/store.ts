import type { Plugin } from "obsidian";
import type { SavedLayout } from "../engine/index.ts";

/** Word count of a file, valid while its modified time and size are unchanged. */
export interface CachedCount {
	mtime: number;
	size: number;
	words: number;
}

interface CacheFile {
	layout: SavedLayout | null;
	counts: Record<string, CachedCount>;
}

/**
 * Remembers resting places and word counts in map.json inside the plugin's own folder.
 * It is only a cache: deleting it just makes the map lay itself out again.
 */
export class MapStore {
	layout: SavedLayout | null = null;
	counts = new Map<string, CachedCount>();
	private readonly plugin: Plugin;
	private readonly path: string;
	private written = "";
	private queue: Promise<void> = Promise.resolve();

	constructor(plugin: Plugin) {
		this.plugin = plugin;
		this.path = `${plugin.manifest.dir ?? `${plugin.app.vault.configDir}/plugins/${plugin.manifest.id}`}/map.json`;
	}

	async load(): Promise<void> {
		const { adapter } = this.plugin.app.vault;
		try {
			if (!(await adapter.exists(this.path))) return;
			const text = await adapter.read(this.path);
			const raw = JSON.parse(text) as Partial<CacheFile>;
			this.layout = validLayout(raw.layout);
			this.counts = validCounts(raw.counts);
			this.written = text;
		} catch (error) {
			console.warn("Constellation: starting with a fresh map because map.json couldn't be read.", error);
		}
	}

	/** Writes one at a time, and only when something changed. */
	save(): Promise<void> {
		this.queue = this.queue.then(async () => {
			const text = JSON.stringify({ layout: this.layout, counts: Object.fromEntries(this.counts) } satisfies CacheFile);
			if (text === this.written) return;
			try {
				await this.plugin.app.vault.adapter.write(this.path, text);
				this.written = text;
			} catch (error) {
				console.error("Constellation: couldn't save map.json.", error);
			}
		});
		return this.queue;
	}
}

function validLayout(raw: unknown): SavedLayout | null {
	const layout = raw as SavedLayout | null | undefined;
	if (layout?.version !== 2) return null;
	const points = (source: unknown) =>
		Object.fromEntries(
			Object.entries(source && typeof source === "object" ? source : {}).filter(
				([, p]) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
			),
		) as Record<string, [number, number]>;
	const notes = Object.fromEntries(
		Object.entries(points(layout.notes)).filter(([, [lane]]) => Number.isInteger(lane) && lane >= 0 && lane < 500),
	);
	const groups = Object.fromEntries(Object.entries(points(layout.groups)).filter(([, p]) => p.every((n) => Math.abs(n) < 1e6)));
	return { version: 2, groups, notes };
}

function validCounts(raw: unknown): Map<string, CachedCount> {
	const entries = Object.entries(raw && typeof raw === "object" ? raw : {}) as [string, CachedCount][];
	return new Map(entries.filter(([, c]) => c && [c.mtime, c.size, c.words].every(Number.isFinite)));
}
