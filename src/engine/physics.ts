import type { SpatialGrid } from "./grid.ts";
import type { Dot, Group } from "./model.ts";
import { TUNING } from "./tuning.ts";

const M = TUNING.motion;
const C = TUNING.cursor;

/** The cursor as a physical presence, in world units. */
export interface CursorField {
	/** Position at the start and end of the frame, so fast sweeps leave no gaps. */
	fromX: number;
	fromY: number;
	toX: number;
	toY: number;
	/** 0 = absent, 1 = fully present. */
	presence: number;
	/** CSS pixels per second, smoothed. */
	speed: number;
	/** Camera zoom, so the effect feels the same at every zoom level. */
	zoom: number;
}

export interface MotionOptions {
	gravity: number;
	repulsion: number;
	dotSize: number;
}

/** Slow, layered sine drift. A function of time alone, so it costs nothing to pause. */
export function drift(groups: Iterable<Group>, time: number, amount: number): void {
	const { dot: reach, cluster } = TUNING.ambient;
	for (const group of groups) {
		const p = group.phase;
		group.driftX = amount * cluster * (Math.sin(time * 0.13 + p[0]!) + 0.5 * Math.sin(time * 0.071 + p[1]!));
		group.driftY = amount * cluster * (Math.sin(time * 0.11 + p[2]!) + 0.5 * Math.sin(time * 0.083 + p[3]!));
		for (const dot of group.dots) {
			const q = dot.phase;
			const pace = time * q[4]!;
			dot.driftX = group.driftX + amount * reach * (Math.sin(pace * 0.42 + q[0]!) + 0.55 * Math.sin(pace * 0.23 + q[1]!));
			dot.driftY = group.driftY + amount * reach * (Math.sin(pace * 0.37 + q[2]!) + 0.55 * Math.sin(pace * 0.27 + q[3]!));
		}
	}
}

/**
 * Moves dots that have been disturbed. Each has a damped spring back to its resting place.
 * Undisturbed dots are asleep and skipped, so a calm map of thousands costs almost nothing.
 */
export class Physics {
	private carry = 0;
	awakeCount = 0;

	/** Returns 0 to 1: how far between the last two fixed steps this frame falls. */
	advance(dots: Dot[], grid: SpatialGrid, cursor: CursorField, options: MotionOptions, dt: number): number {
		this.carry += dt;
		let steps = Math.floor(this.carry / M.step);
		this.carry -= steps * M.step;
		steps = Math.min(steps, M.maxSteps);
		for (let s = 0; s < steps; s++) {
			const t = (s + 1) / steps;
			const cx = cursor.fromX + (cursor.toX - cursor.fromX) * t;
			const cy = cursor.fromY + (cursor.toY - cursor.fromY) * t;
			this.step(dots, grid, cursor, cx, cy, options);
		}
		return this.carry / M.step;
	}

	private step(dots: Dot[], grid: SpatialGrid, cursor: CursorField, cx: number, cy: number, options: MotionOptions): void {
		const h = M.step;
		const omega = M.spring * Math.sqrt(options.gravity);
		const stiffness = omega * omega;
		const friction = 2 * M.damping * omega;

		if (cursor.presence > 0.01 && options.repulsion > 0) this.pushFromCursor(dots, grid, cursor, cx, cy, options.repulsion);

		let awake = 0;
		for (let i = 0; i < dots.length; i++) {
			const dot = dots[i]!;
			if (!dot.awake) continue;
			awake++;
			dot.prevX = dot.offX;
			dot.prevY = dot.offY;

			if (dot.held) {
				// Under the pointer: ease to a standstill where it was caught.
				const ease = 1 - Math.exp(-16 * h);
				dot.offX += (dot.held.x - dot.homeX - dot.driftX - dot.offX) * ease;
				dot.offY += (dot.held.y - dot.homeY - dot.driftY - dot.offY) * ease;
				dot.velX = dot.velY = 0;
				continue;
			}

			this.bump(dots, grid, i, options.dotSize);

			const offset = Math.hypot(dot.offX, dot.offY);
			const spring = stiffness * (offset > M.springReach ? M.springReach / offset : 1);
			// Semi-implicit Euler with implicit friction: stable, and never adds energy.
			dot.velX = (dot.velX - spring * dot.offX * h) / (1 + friction * h);
			dot.velY = (dot.velY - spring * dot.offY * h) / (1 + friction * h);
			dot.offX += dot.velX * h;
			dot.offY += dot.velY * h;

			if (Math.abs(dot.offX) + Math.abs(dot.offY) < M.sleepOffset && Math.abs(dot.velX) + Math.abs(dot.velY) < M.sleepSpeed) {
				dot.offX = dot.offY = dot.velX = dot.velY = dot.prevX = dot.prevY = 0;
				dot.awake = false;
			}
		}
		this.awakeCount = awake;
	}

	private pushFromCursor(dots: Dot[], grid: SpatialGrid, cursor: CursorField, cx: number, cy: number, strength: number): void {
		const radius = C.radius / cursor.zoom;
		// A faster cursor spends less time beside each dot, so its push has to grow with speed just to feel the same.
		const speed = Math.min(cursor.speed, C.fastest);
		const moving = C.moving * speed * Math.min(1, speed / C.brisk) * (1 + speed / 2200);
		const force = ((C.still + moving) * strength * cursor.presence) / cursor.zoom;
		const slow = Math.max(0, 1 - speed / C.brisk);
		const speedLimit = (C.maxSpeed * Math.sqrt(strength)) / cursor.zoom;
		const carryLimit = (C.maxCarry * Math.sqrt(strength)) / cursor.zoom;
		grid.near(cx, cy, radius, (i) => {
			const dot = dots[i]!;
			if (dot.held || dot.dying) return;
			let dx = dot.homeX + dot.driftX + dot.offX - cx;
			let dy = dot.homeY + dot.driftY + dot.offY - cy;
			let d = Math.hypot(dx, dy);
			if (d >= radius) return;
			if (d < 1e-3) {
				dx = Math.cos(dot.phase[1]!);
				dy = Math.sin(dot.phase[1]!);
				d = 1;
			}
			const near = 1 - d / radius;
			// The further a dot is already from home, the less the cursor can move it.
			const stray = Math.min(1, Math.hypot(dot.offX, dot.offY) / carryLimit);
			const aim = Math.min(1, (Math.hypot(dot.homeX + dot.driftX - cx, dot.homeY + dot.driftY - cy) * cursor.zoom) / C.aim);
			const reach = 1 - slow * (1 - aim * aim);
			const push = (force * reach * near * near * (1 - stray * stray) * M.step) / (dot.mass * d);
			dot.velX += dx * push;
			dot.velY += dy * push;
			const pace = Math.hypot(dot.velX, dot.velY);
			if (pace > speedLimit) {
				dot.velX *= speedLimit / pace;
				dot.velY *= speedLimit / pace;
			}
			dot.awake = true;
		});
	}

	/** Disturbed dots nudge others aside instead of passing through them. */
	private bump(dots: Dot[], grid: SpatialGrid, i: number, dotSize: number): void {
		const dot = dots[i]!;
		const x = dot.homeX + dot.driftX + dot.offX;
		const y = dot.homeY + dot.driftY + dot.offY;
		const { group } = dot;
		const hx = x - group.x - group.driftX;
		const hy = y - group.y - group.driftY;
		const hd = Math.hypot(hx, hy);
		const clear = group.radius + dot.radius + M.bumpPadding * 2;
		if (hd < clear && hd > 1e-3) {
			const push = (M.bump * (clear - hd) * M.step) / hd;
			dot.velX += hx * push;
			dot.velY += hy * push;
		}
		grid.near(x, y, dot.radius + TUNING.size.max * dotSize + M.bumpPadding, (j) => {
			if (j === i) return;
			const other = dots[j]!;
			if (other.dying) return;
			const dx = x - (other.homeX + other.driftX + other.offX);
			const dy = y - (other.homeY + other.driftY + other.offY);
			const d2 = dx * dx + dy * dy;
			let want = dot.radius + other.radius + M.bumpPadding;
			if (d2 >= want * want || d2 < 1e-6) return;
			// Dots that rest close together are allowed to, or they would never settle.
			want = Math.min(want, Math.hypot(dot.homeX + dot.driftX - other.homeX - other.driftX, dot.homeY + dot.driftY - other.homeY - other.driftY));
			if (d2 >= want * want) return;
			const d = Math.sqrt(d2);
			const push = (M.bump * (want - d) * M.step) / d;
			dot.velX += (dx * push) / dot.mass;
			dot.velY += (dy * push) / dot.mass;
			// An awake neighbour applies its own half when its turn comes.
			if (!other.awake) {
				other.velX -= (dx * push) / other.mass;
				other.velY -= (dy * push) / other.mass;
				other.awake = true;
			}
		});
	}
}
