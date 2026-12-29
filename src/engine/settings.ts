/** User-facing settings. The plugin's settings page and the preview panel are both generated from SETTING_SPECS. */
export interface ConstellationSettings {
	dotSize: number;
	glow: number;
	gravity: number;
	repulsion: number;
	ambient: number;
	clusterSpacing: number;
	webOpacity: number;
	connectionOpacity: number;
	holdMs: number;
}

export const DEFAULT_SETTINGS: Readonly<ConstellationSettings> = {
	dotSize: 1,
	glow: 1,
	gravity: 1,
	repulsion: 1,
	ambient: 1,
	clusterSpacing: 1,
	webOpacity: 0.1,
	connectionOpacity: 0.5,
	holdMs: 400,
};

export interface SettingSpec {
	key: keyof ConstellationSettings;
	name: string;
	desc: string;
	min: number;
	max: number;
	step: number;
	unit: "%" | "ms";
}

export const SETTING_SPECS: readonly SettingSpec[] = [
	{ key: "dotSize", name: "Dot size", desc: "Overall size of the dots.", min: 0.5, max: 2, step: 0.05, unit: "%" },
	{ key: "glow", name: "Glow intensity", desc: "How much light surrounds each dot.", min: 0, max: 2.5, step: 0.05, unit: "%" },
	{ key: "gravity", name: "Gravity strength", desc: "Higher pulls orbits closer to their folder's centre and brings dots home sooner.", min: 0.3, max: 2.5, step: 0.05, unit: "%" },
	{ key: "repulsion", name: "Cursor repulsion", desc: "How strongly dots move away from the cursor.", min: 0, max: 2.5, step: 0.05, unit: "%" },
	{ key: "ambient", name: "Ambient movement", desc: "How quickly notes orbit and how much they drift. At zero the map rests completely still.", min: 0, max: 3, step: 0.05, unit: "%" },
	{ key: "clusterSpacing", name: "Cluster spacing", desc: "Empty space between folders.", min: 0.3, max: 2.5, step: 0.05, unit: "%" },
	{ key: "webOpacity", name: "Faint lines", desc: "Brightness of the lines that always join linked notes. At zero, lines only appear when you hold a dot.", min: 0, max: 0.4, step: 0.01, unit: "%" },
	{ key: "connectionOpacity", name: "Connection opacity", desc: "Brightness of the lines revealed by holding a dot.", min: 0.1, max: 1, step: 0.05, unit: "%" },
	{ key: "holdMs", name: "Hold duration", desc: "How long to hold a dot before its connections appear.", min: 200, max: 1000, step: 25, unit: "ms" },
];

/** Accepts anything (such as a hand-edited data.json) and returns complete, in-range settings. */
export function sanitizeSettings(raw: unknown): ConstellationSettings {
	const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
	const out = { ...DEFAULT_SETTINGS };
	for (const { key, min, max } of SETTING_SPECS) {
		const value = source[key];
		if (typeof value === "number" && Number.isFinite(value)) out[key] = Math.min(max, Math.max(min, value));
	}
	return out;
}

export function formatSetting(spec: SettingSpec, value: number): string {
	return spec.unit === "ms" ? `${Math.round(value)} ms` : `${Math.round(value * 100)}%`;
}
