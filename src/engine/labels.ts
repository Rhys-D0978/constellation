import type { Camera } from "./camera.ts";
import type { Dot, Group } from "./model.ts";

const MARGIN = 12;

/** One floating piece of text that fades in and out and follows the map. */
class Label {
	readonly el: HTMLElement;
	private width = 0;
	private height = 0;
	private shown = false;
	private text = "";

	constructor(host: HTMLElement, className: string) {
		this.el = host.ownerDocument.createElement("div");
		this.el.className = className;
		this.el.setAttribute("aria-hidden", "true");
		host.append(this.el);
	}

	/** Lines of text. The first is the title, any others are quieter. */
	set(...lines: string[]): void {
		const text = lines.join("\n");
		if (text === this.text) return;
		this.text = text;
		this.el.replaceChildren(
			...lines.map((line) => {
				const row = this.el.ownerDocument.createElement("div");
				row.textContent = line;
				return row;
			}),
		);
		this.width = this.el.offsetWidth;
		this.height = this.el.offsetHeight;
	}

	show(visible: boolean): void {
		if (visible === this.shown) return;
		this.shown = visible;
		this.el.classList.toggle("is-visible", visible);
	}

	/** Centred on x, just below y. Unlike a tooltip it may leave the view with the dot it names. */
	pin(x: number, y: number, size: number, opacity: number): void {
		const scale = size / 13;
		this.el.style.opacity = opacity.toFixed(3);
		this.el.style.transform = `translate3d(${(x - (this.width * scale) / 2).toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
	}

	/** Centred on x. Sits above y, or below it when there is no room above. */
	place(x: number, y: number, gap: number, camera: Camera): void {
		const left = clamp(x - this.width / 2, MARGIN, camera.width - this.width - MARGIN);
		let top = y - gap - this.height;
		if (top < MARGIN) top = y + gap;
		top = clamp(top, MARGIN, camera.height - this.height - MARGIN);
		this.el.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0)`;
	}
}

/** The only text on the map: each folder's title, and the note under the pointer. */
export class Labels {
	private readonly host: HTMLElement;
	private readonly rootName: string;
	private readonly note: Label;
	private readonly titles = new Map<Group, Label>();
	private dot: Dot | null = null;

	constructor(host: HTMLElement, rootName: string) {
		this.host = host;
		this.rootName = rootName;
		this.note = new Label(host, "constellation-note");
	}

	/** Titles sit just under each folder's centre and fade with it. */
	updateTitles(groups: readonly Group[], camera: Camera): void {
		for (const [group, label] of this.titles) {
			if (groups.includes(group)) continue;
			label.el.remove();
			this.titles.delete(group);
		}
		const size = Math.min(15, Math.max(10, 11.5 * camera.zoom ** 0.22));
		for (const group of groups) {
			let label = this.titles.get(group);
			if (!label) {
				label = new Label(this.host, "constellation-title");
				this.titles.set(group, label);
			}
			label.set(group.id || this.rootName);
			const y = camera.screenY(group.y + group.driftY) + group.radius * camera.dotScale + 7;
			label.pin(camera.screenX(group.x + group.driftX), y, size, Math.max(0, group.life) * group.light);
		}
	}

	updateNote(dot: Dot | null, dotRadius: number, camera: Camera): void {
		if (dot) {
			this.dot = dot;
			this.note.set(dot.title, `${dot.words.toLocaleString()} ${dot.words === 1 ? "word" : "words"}`);
		}
		this.note.show(dot !== null);
		// Keep following while fading out.
		if (this.dot) this.note.place(camera.screenX(this.dot.x), camera.screenY(this.dot.y), dotRadius + 10, camera);
	}

	destroy(): void {
		this.note.el.remove();
		for (const label of this.titles.values()) label.el.remove();
	}
}

function clamp(value: number, low: number, high: number): number {
	return Math.max(low, Math.min(Math.max(low, high), value));
}
