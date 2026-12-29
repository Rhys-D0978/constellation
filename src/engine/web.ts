import type { Dot } from "./model.ts";

/** One faint, always-visible connection between two notes. */
export interface Thread {
	a: Dot;
	b: Dot;
	/** 0 to 1: eased in when a link is made, and out when it is removed. */
	life: number;
	leaving: boolean;
}

const FADE_SECONDS = 1.2;

/** The faint lines joining every pair of linked notes. */
export class Web {
	threads: Thread[] = [];
	/** 0 to 1: how visible the web is. It steps back while a note is selected. */
	presence = 1;
	private target = 1;
	private changing = false;

	get animating(): boolean {
		return this.changing || this.presence !== this.target;
	}

	/** Brings the threads in step with the vault's links, animating only what changed. */
	refresh(neighbours: ReadonlyMap<Dot, ReadonlySet<Dot>>): void {
		const drawn = new Map<Dot, Set<Dot>>();
		const mark = (a: Dot, b: Dot) => {
			const set = drawn.get(a);
			if (set) set.add(b);
			else drawn.set(a, new Set([b]));
		};
		for (const thread of this.threads) {
			thread.leaving = !neighbours.get(thread.a)?.has(thread.b);
			mark(thread.a, thread.b);
			mark(thread.b, thread.a);
		}
		for (const [a, others] of neighbours) {
			for (const b of others) {
				if (drawn.get(a)?.has(b)) continue;
				this.threads.push({ a, b, life: 0, leaving: false });
				mark(a, b);
				mark(b, a);
			}
		}
		this.changing = true;
	}

	update(dt: number, target: number): void {
		this.target = target;
		const gap = target - this.presence;
		this.presence = Math.abs(gap) < 0.002 ? target : this.presence + gap * (1 - Math.exp(-dt / 0.25));
		if (!this.changing) return;
		let gone = false;
		let moving = false;
		for (const thread of this.threads) {
			if (thread.leaving) {
				thread.life -= dt / FADE_SECONDS;
				if (thread.life <= 0) gone = true;
				else moving = true;
			} else if (thread.life < 1) {
				thread.life = Math.min(1, thread.life + dt / FADE_SECONDS);
				if (thread.life < 1) moving = true;
			}
		}
		if (gone) this.threads = this.threads.filter((t) => t.life > 0 || !t.leaving);
		this.changing = moving;
	}

	/** Lines to notes that have finished fading away. */
	prune(): void {
		this.threads = this.threads.filter((t) => !(t.a.dying && t.a.life <= 0) && !(t.b.dying && t.b.life <= 0));
	}
}
