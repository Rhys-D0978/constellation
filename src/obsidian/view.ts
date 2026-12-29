import { ItemView, TFile, type WorkspaceLeaf } from "obsidian";
import { Constellation, type ConstellationSettings } from "../engine/index.ts";
import type { MapStore } from "./store.ts";
import { VaultWatcher } from "./vault-watcher.ts";

export const VIEW_TYPE = "constellation-view";

/** The Constellation tab: connects the engine to Obsidian and nothing more. */
export class ConstellationView extends ItemView {
	private map: Constellation | null = null;
	private watcher: VaultWatcher | null = null;
	private readonly store: MapStore;
	private readonly settings: () => ConstellationSettings;

	constructor(leaf: WorkspaceLeaf, store: MapStore, settings: () => ConstellationSettings) {
		super(leaf);
		this.store = store;
		this.settings = settings;
		this.icon = "constellation";
		this.navigation = false;
	}

	override getViewType(): string {
		return VIEW_TYPE;
	}

	override getDisplayText(): string {
		return "Constellation";
	}

	override async onOpen(): Promise<void> {
		// Moving the tab to its own window needs a fresh canvas there.
		this.register(
			this.contentEl.onWindowMigrated(() => {
				this.stop();
				this.start();
			}),
		);
		this.app.workspace.onLayoutReady(() => this.start());
	}

	override async onClose(): Promise<void> {
		this.stop();
	}

	applySettings(): void {
		this.map?.setSettings(this.settings());
	}

	/** Fills the screen with the map alone. Esc or the same command brings Obsidian back. */
	async toggleMaximised(): Promise<void> {
		const { ownerDocument } = this.contentEl;
		if (ownerDocument.fullscreenElement) await ownerDocument.exitFullscreen();
		else await this.contentEl.requestFullscreen();
	}

	private start(): void {
		if (this.map || !this.contentEl.isConnected) return;
		this.contentEl.empty();
		try {
			const map = new Constellation(this.contentEl, {
				settings: this.settings(),
				rootName: this.app.vault.getName(),
				layout: this.store.layout,
				onOpen: (path) => void this.openNote(path),
				onSettled: () => this.remember(),
			});
			this.map = map;
			this.watcher = this.addChild(
				new VaultWatcher(this.app, this.store, {
					changed: (graph) => map.setGraph(graph),
					noteRenamed: (from, to) => map.rename(from, to),
					folderRenamed: (from, to) => map.renameGroup(from, to),
				}),
			);
		} catch (error) {
			console.error(error);
			this.contentEl.createDiv({ cls: "constellation-message", text: error instanceof Error ? error.message : String(error) });
		}
	}

	private stop(): void {
		if (this.watcher) this.removeChild(this.watcher);
		this.watcher = null;
		if (this.map) {
			this.remember();
			this.map.destroy();
		}
		this.map = null;
	}

	private remember(): void {
		// An empty map means the vault hadn't loaded yet, and must not replace a good layout.
		if (!this.map?.inspect().dots.length) return;
		this.store.layout = this.map.saveLayout();
		void this.store.save();
	}

	/** Opens a note beside the map, or goes to it if it is already open. */
	private async openNote(path: string): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const { workspace } = this.app;
		if (this.contentEl.ownerDocument.fullscreenElement) await this.contentEl.ownerDocument.exitFullscreen();
		const open = workspace.getLeavesOfType("markdown").find((leaf) => {
			return (leaf.getViewState().state as { file?: string } | undefined)?.file === path;
		});
		if (open) {
			await workspace.revealLeaf(open);
			workspace.setActiveLeaf(open, { focus: true });
		} else await workspace.getLeaf("tab").openFile(file);
	}
}
