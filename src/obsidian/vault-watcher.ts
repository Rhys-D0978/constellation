import { Component, TFile, TFolder, debounce, type App } from "obsidian";
import { countWords, type GraphInput, type NoteInput } from "../engine/index.ts";
import type { MapStore } from "./store.ts";

export interface VaultListener {
	changed(graph: GraphInput): void;
	noteRenamed(from: string, to: string): void;
	folderRenamed(from: string, to: string): void;
}

const READ_AT_ONCE = 24;

/**
 * Turns the vault into the engine's simple list of notes and links. Read-only.
 * Every event leads to the same comparison against the vault, so a missed or odd event can't leave the map wrong.
 */
export class VaultWatcher extends Component {
	private readonly app: App;
	private readonly store: MapStore;
	private readonly listener: VaultListener;
	private stopped = false;
	private running = false;
	private again = false;

	constructor(app: App, store: MapStore, listener: VaultListener) {
		super();
		this.app = app;
		this.store = store;
		this.listener = listener;
	}

	override onload(): void {
		const { vault, metadataCache } = this.app;
		const soon = debounce(() => void this.refresh(), 350, false);
		this.register(() => soon.cancel());
		this.registerEvent(vault.on("create", soon));
		this.registerEvent(vault.on("delete", soon));
		this.registerEvent(vault.on("modify", (file) => void (isNote(file) && soon())));
		this.registerEvent(
			vault.on("rename", (file, oldPath) => {
				if (file instanceof TFolder) {
					if (!oldPath.includes("/") && !file.path.includes("/")) this.listener.folderRenamed(oldPath, file.path);
				} else if (isNote(file)) {
					const count = this.store.counts.get(oldPath);
					if (count) this.store.counts.set(file.path, count);
					this.listener.noteRenamed(oldPath, file.path);
				}
				soon();
			}),
		);
		this.registerEvent(metadataCache.on("resolved", soon));
		void this.refresh();
	}

	override onunload(): void {
		this.stopped = true;
	}

	private async refresh(): Promise<void> {
		if (this.running) {
			this.again = true;
			return;
		}
		this.running = true;
		try {
			do {
				this.again = false;
				await this.countChanged();
				if (this.stopped) return;
				this.listener.changed(this.read());
			} while (this.again);
		} catch (error) {
			console.error("Constellation: couldn't read the vault.", error);
		} finally {
			this.running = false;
		}
	}

	/** Reads only files that are new or have changed since they were last counted. */
	private async countChanged(): Promise<void> {
		const { vault } = this.app;
		const { counts } = this.store;
		const files = vault.getMarkdownFiles();
		const stale = files.filter((file) => {
			const known = counts.get(file.path);
			return !known || known.mtime !== file.stat.mtime || known.size !== file.stat.size;
		});
		for (let i = 0; i < stale.length && !this.stopped; i += READ_AT_ONCE) {
			await Promise.all(
				stale.slice(i, i + READ_AT_ONCE).map(async (file) => {
					const { mtime, size } = file.stat;
					try {
						counts.set(file.path, { mtime, size, words: countWords(await vault.cachedRead(file)) });
					} catch {
						// Deleted or locked mid-read. The next event will pick it up.
					}
				}),
			);
		}
		const present = new Set(files.map((file) => file.path));
		for (const path of counts.keys()) if (!present.has(path)) counts.delete(path);
	}

	private read(): GraphInput {
		const notes: NoteInput[] = this.app.vault.getMarkdownFiles().map((file) => {
			const folders = file.path.split("/").slice(0, -1);
			return {
				id: file.path,
				title: file.basename,
				group: folders[0] ?? "",
				subgroup: folders.slice(1).join("/"),
				words: this.store.counts.get(file.path)?.words ?? 0,
			};
		});
		const known = new Set(notes.map((note) => note.id));
		const links: [string, string][] = [];
		for (const [from, targets] of Object.entries(this.app.metadataCache.resolvedLinks)) {
			if (!known.has(from)) continue;
			for (const to of Object.keys(targets)) if (to !== from && known.has(to)) links.push([from, to]);
		}
		return { notes, links };
	}
}

function isNote(file: unknown): file is TFile {
	return file instanceof TFile && file.extension === "md";
}
