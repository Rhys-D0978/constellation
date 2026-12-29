/**
 * Turns pointer events into intentions: click, hold, pan or double-click.
 * It has no knowledge of the DOM and is given the time, so every case can be tested exactly.
 */
export interface GestureHandlers<T> {
	click(target: T): void;
	hold(target: T): void;
	emptyClick(): void;
	emptyDoubleClick(): void;
	panStart(): void;
	pan(dx: number, dy: number): void;
	panEnd(vx: number, vy: number): void;
}

type State<T> =
	| { kind: "idle" }
	| { kind: "press"; target: T | null; x: number; y: number; at: number }
	| { kind: "pan"; x: number; y: number; at: number; vx: number; vy: number }
	| { kind: "held" };

/** Pixels of travel before a press becomes a drag. A little hand tremor on a dot is forgiven. */
const SLOP_DOT = 7;
const SLOP_EMPTY = 4;
const DOUBLE_MS = 260;
const DOUBLE_PX = 14;

export class Gestures<T> {
	holdMs: number;
	private state: State<T> = { kind: "idle" };
	/** An empty click waiting to see whether it becomes a double-click. */
	private pending: { x: number; y: number; at: number } | null = null;
	private readonly on: GestureHandlers<T>;

	constructor(handlers: GestureHandlers<T>, holdMs: number) {
		this.on = handlers;
		this.holdMs = holdMs;
	}

	get active(): boolean {
		return this.state.kind !== "idle" || this.pending !== null;
	}
	get panning(): boolean {
		return this.state.kind === "pan";
	}
	get pressed(): T | null {
		return this.state.kind === "press" ? this.state.target : null;
	}
	/** 0 to 1 while a dot is being held, for the anticipatory glow. */
	progress(now: number): number {
		return this.pressed ? Math.min(1, (now - (this.state as { at: number }).at) / this.holdMs) : 0;
	}

	down(x: number, y: number, target: T | null, now: number): void {
		this.tick(now);
		if (target) this.settlePending();
		this.state = { kind: "press", target, x, y, at: now };
	}

	move(x: number, y: number, now: number): void {
		this.tick(now);
		const s = this.state;
		if (s.kind === "press") {
			if (Math.hypot(x - s.x, y - s.y) <= (s.target ? SLOP_DOT : SLOP_EMPTY)) return;
			this.settlePending();
			this.state = { kind: "pan", x, y, at: now, vx: 0, vy: 0 };
			this.on.panStart();
			this.on.pan(x - s.x, y - s.y);
		} else if (s.kind === "pan") {
			const dx = x - s.x;
			const dy = y - s.y;
			const dt = Math.max(1, now - s.at) / 1000;
			const blend = 1 - Math.exp(-dt / 0.04);
			s.vx += (dx / dt - s.vx) * blend;
			s.vy += (dy / dt - s.vy) * blend;
			s.x = x;
			s.y = y;
			s.at = now;
			this.on.pan(dx, dy);
		}
	}

	up(x: number, y: number, now: number): void {
		this.tick(now);
		const s = this.state;
		this.state = { kind: "idle" };
		if (s.kind === "pan") {
			// Pausing before letting go means "stay here".
			const still = now - s.at > 60;
			this.on.panEnd(still ? 0 : s.vx, still ? 0 : s.vy);
		} else if (s.kind === "press") {
			if (s.target) this.on.click(s.target);
			else if (this.pending && Math.hypot(x - this.pending.x, y - this.pending.y) <= DOUBLE_PX) {
				this.pending = null;
				this.on.emptyDoubleClick();
			} else {
				this.settlePending();
				this.pending = { x, y, at: now };
			}
		}
	}

	/** The system took the pointer away, or the window lost focus. Nothing should happen. */
	cancel(): void {
		if (this.state.kind === "pan") this.on.panEnd(0, 0);
		this.state = { kind: "idle" };
		this.pending = null;
	}

	/** Forget a dot that no longer exists. */
	drop(target: T): void {
		if (this.pressed === target) this.state = { kind: "held" };
	}

	/** Call every frame: fires anything that depends on time passing. */
	tick(now: number): void {
		const s = this.state;
		if (s.kind === "press" && s.target && now - s.at >= this.holdMs) {
			this.state = { kind: "held" };
			this.on.hold(s.target);
		}
		// A second press in progress may still complete the double-click.
		if (this.pending && s.kind !== "press" && now - this.pending.at > DOUBLE_MS) this.settlePending();
	}

	private settlePending(): void {
		if (!this.pending) return;
		this.pending = null;
		this.on.emptyClick();
	}
}
