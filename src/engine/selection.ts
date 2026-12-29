import type { Dot } from "./model.ts";

/** One visible connection. It outlives the selection briefly so it can fade. */
export interface Line {
	from: Dot;
	to: Dot;
	delay: number;
	/** 0 to 1: how far it has reached. */
	reach: number;
	/** 0 to 1: visibility. */
	fade: number;
	leaving: boolean;
}

const REACH_SECONDS = 0.75;

export class Selection {
	dot: Dot | null = null;
	lines: Line[] = [];
	private related = new Set<Dot>();

	get animating(): boolean {
		return this.lines.some((l) => l.leaving || l.reach < 1 || l.fade < 1);
	}

	isLit(dot: Dot): boolean {
		return !this.dot || dot === this.dot || this.related.has(dot);
	}

	select(dot: Dot | null, neighbours: ReadonlySet<Dot> | undefined): void {
		if (dot === this.dot) return;
		for (const line of this.lines) line.leaving = true;
		this.dot = dot;
		this.related = new Set();
		if (dot) this.refresh(neighbours);
	}

	/** Brings lines in step with the vault's links, animating only what changed. */
	refresh(neighbours: ReadonlySet<Dot> | undefined): void {
		const dot = this.dot;
		if (!dot) return;
		this.related = new Set(neighbours);
		const drawn = new Set<Dot>();
		for (const line of this.lines) {
			if (line.leaving || line.from !== dot) continue;
			if (this.related.has(line.to)) drawn.add(line.to);
			else line.leaving = true;
		}
		const fresh = [...this.related].filter((other) => !drawn.has(other));
		const distance = (other: Dot) => Math.hypot(other.x - dot.x, other.y - dot.y);
		const furthest = Math.max(1, ...fresh.map(distance));
		for (const to of fresh) {
			this.lines.push({ from: dot, to, delay: 0.16 * (distance(to) / furthest), reach: 0, fade: 1, leaving: false });
		}
	}

	/** Lines to a note that has gone. */
	forget(dot: Dot): void {
		this.lines = this.lines.filter((l) => l.from !== dot && l.to !== dot);
		this.related.delete(dot);
		if (this.dot === dot) this.select(null, undefined);
	}

	update(dt: number): void {
		if (!this.lines.length) return;
		for (const line of this.lines) {
			if (line.leaving) line.fade -= dt / 0.4;
			else if (line.delay > 0) line.delay -= dt;
			else line.reach = Math.min(1, line.reach + dt / REACH_SECONDS);
		}
		this.lines = this.lines.filter((l) => l.fade > 0);
	}
}

export function easeOut(t: number): number {
	return 1 - (1 - t) ** 3;
}
