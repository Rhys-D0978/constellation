import { Plugin, addIcon, debounce } from "obsidian";
import { DEFAULT_SETTINGS, sanitizeSettings, type ConstellationSettings } from "../engine/index.ts";
import { ConstellationSettingTab } from "./settings-tab.ts";
import { MapStore } from "./store.ts";
import { ConstellationView, VIEW_TYPE } from "./view.ts";

const ICON = `<g fill="currentColor"><circle cx="22" cy="66" r="8"/><circle cx="46" cy="30" r="11"/><circle cx="80" cy="46" r="7"/><circle cx="62" cy="78" r="5"/></g>`;

export default class ConstellationPlugin extends Plugin {
	override settings: ConstellationSettings = { ...DEFAULT_SETTINGS };
	private readonly saveSoon = debounce(() => void this.saveData(this.settings), 400, true);

	override async onload(): Promise<void> {
		this.settings = sanitizeSettings(await this.loadData());
		const store = new MapStore(this);
		await store.load();

		addIcon("constellation", ICON);
		this.registerView(VIEW_TYPE, (leaf) => new ConstellationView(leaf, store, () => this.settings));
		this.addRibbonIcon("constellation", "Open Constellation", () => void this.open());
		this.addCommand({ id: "open", name: "Open Constellation", callback: () => void this.open() });
		this.addCommand({
			id: "toggle-maximised",
			name: "Toggle full screen",
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(ConstellationView);
				if (!view) return false;
				if (!checking) void view.toggleMaximised();
				return true;
			},
		});
		this.addSettingTab(new ConstellationSettingTab(this));
	}

	override onunload(): void {
		this.saveSoon.run();
	}

	updateSettings(change: Partial<ConstellationSettings>): void {
		this.settings = sanitizeSettings({ ...this.settings, ...change });
		this.saveSoon();
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
			if (leaf.view instanceof ConstellationView) leaf.view.applySettings();
		}
	}

	/** Goes to the map if it is already open, otherwise opens it in a new tab. */
	private async open(): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(VIEW_TYPE)[0];
		const leaf = existing ?? workspace.getLeaf("tab");
		if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true });
		await workspace.revealLeaf(leaf);
		workspace.setActiveLeaf(leaf, { focus: true });
	}
}
