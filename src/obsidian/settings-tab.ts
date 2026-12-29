import { PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_SETTINGS, SETTING_SPECS, formatSetting } from "../engine/index.ts";
import type ConstellationPlugin from "./main.ts";

export class ConstellationSettingTab extends PluginSettingTab {
	private readonly plugin: ConstellationPlugin;

	constructor(plugin: ConstellationPlugin) {
		super(plugin.app, plugin);
		this.plugin = plugin;
	}

	override display(): void {
		const { containerEl, plugin } = this;
		containerEl.empty();
		for (const spec of SETTING_SPECS) {
			const setting = new Setting(containerEl).setName(spec.name).setDesc(spec.desc);
			const value = setting.controlEl.createSpan({ cls: "setting-item-description" });
			const show = () => value.setText(formatSetting(spec, plugin.settings[spec.key]));
			show();
			setting.addSlider((slider) =>
				slider
					.setLimits(spec.min, spec.max, spec.step)
					.setValue(plugin.settings[spec.key])
					.setInstant(true)
					.onChange((next) => {
						plugin.updateSettings({ [spec.key]: next });
						show();
					}),
			);
			setting.addExtraButton((button) =>
				button
					.setIcon("rotate-ccw")
					.setTooltip("Restore default")
					.onClick(() => {
						plugin.updateSettings({ [spec.key]: DEFAULT_SETTINGS[spec.key] });
						this.display();
					}),
			);
		}
		new Setting(containerEl)
			.setName("Keyboard shortcut")
			.setDesc("Set your own under Settings → Hotkeys. Search for “Constellation”.");
	}
}
