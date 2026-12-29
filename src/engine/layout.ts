import type { Dot, Group } from "./model.ts";
import { hash, randomFrom } from "./random.ts";
import { TUNING } from "./tuning.ts";
import { radiusOf, sizeOf } from "./words.ts";

const L = TUNING.layout;
const O = TUNING.orbit;
const TAU = Math.PI * 2;

export interface LayoutOptions {
	dotSize: number;
	gravity: number;
	clusterSpacing: number;
}

/**
 * Decides where each note belongs: in a lane around its folder's centre, sharing the lane without crowding.
 * Lanes never overlap, so notes can circle at different speeds without colliding.
 * Spacing is only worked out for folders that changed, which is what keeps the map familiar.
 */
export class Layout {
	options: LayoutOptions;
	private energy = 0;

	constructor(options: LayoutOptions) {
		this.options = options;
	}

	get settling(): boolean {
		return this.energy > 0;
	}

	/** Lets a folder (and the space around it) settle again. Small changes need only a little energy. */
	disturb(group: Group, energy: number): void {
		group.energy = Math.max(group.energy, energy);
		this.energy = Math.max(this.energy, energy);
	}

	/** Lets the whole map find a new arrangement, such as after a settings change. */
	reshape(groups: Iterable<Group>): void {
		for (const group of groups) {
			group.balanceX = group.balanceY = 0;
			this.disturb(group, 1);
			this.measure(group);
		}
	}

	// ── Sizes ───────────────────────────────────────────────────────────────

	dotRadius(dot: Dot): number {
		return radiusOf(dot.words) * this.options.dotSize;
	}

	/** The centre grows with everything written in its folder, and always outshines its notes. */
	hubRadius(group: Group): number {
		let words = 0;
		for (const dot of group.dots) words += dot.words;
		return (O.hubMin + (O.hubMax - O.hubMin) * sizeOf(words / 6)) * this.options.dotSize;
	}

	/** Half the length of lane a dot asks for. */
	private slotOf(dot: Dot): number {
		const loose = dot.group.id === "" ? L.rootLooseness : 1;
		return this.dotRadius(dot) + (L.gap * dot.spread * loose) / Math.sqrt(this.options.gravity);
	}

	private firstLane(group: Group): number {
		return this.hubRadius(group) + O.clearance;
	}

	/** Works out how far each lane is from the centre, and how far the folder reaches in all. */
	measure(group: Group): void {
		let edge = this.firstLane(group);
		group.lanes.forEach((lane, k) => {
			let widest = 0;
			for (const dot of lane) widest = Math.max(widest, this.dotRadius(dot));
			const half = widest + O.laneGap / Math.sqrt(this.options.gravity);
			group.laneHalf[k] = half;
			group.laneRadius[k] = edge + half;
			edge += half * 2;
		});
		group.laneRadius.length = group.laneHalf.length = group.lanes.length;
		group.reach = edge;
	}

	/** Where a dot's orbit should be: its lane, give or take a personal wobble that stays inside the lane. */
	private orbitFor(dot: Dot): number {
		const { group, lane } = dot;
		const slack = Math.max(0, group.laneHalf[lane]! - this.dotRadius(dot) - 1.5);
		return group.laneRadius[lane]! + slack * dot.wobble;
	}

	// ── Joining and leaving ─────────────────────────────────────────────────

	/** Gives notes a lane and a place in it. Existing notes keep theirs. */
	seat(group: Group, dots: readonly Dot[]): void {
		const half = radiusOf(400) * this.options.dotSize + O.laneGap / Math.sqrt(this.options.gravity);
		const first = this.firstLane(group);
		const loads = group.lanes.map((lane) => this.load(lane));
		const arrivals = new Map<number, Dot[]>();
		let from = 0;
		for (const dot of dots) {
			const need = 2 * this.slotOf(dot);
			for (let k = from; ; k++) {
				// Uneven filling keeps the lanes from looking mechanical.
				const room = TAU * (group.laneRadius[k] ?? first + half * (2 * k + 1)) * group.fill(k);
				const load = loads[k] ?? 0;
				if (load > 0 && load + need > room) {
					if (k === from && load > room * 0.93) from++;
					continue;
				}
				loads[k] = load + need;
				dot.lane = k;
				(group.lanes[k] ??= []).push(dot);
				const list = arrivals.get(k);
				if (list) list.push(dot);
				else arrivals.set(k, [dot]);
				break;
			}
		}
		this.measure(group);
		for (const [k, fresh] of arrivals) {
			const lane = group.lanes[k]!;
			if (fresh.length === lane.length) this.spreadOut(group, k, lane);
			else for (const dot of fresh) dot.angle = this.widestGap(lane.filter((other) => Number.isFinite(other.angle)));
			for (const dot of fresh) this.arriveAt(dot);
		}
	}

	/** Puts a note back exactly where it was saved. */
	restore(dot: Dot, lane: number, angle: number): void {
		dot.lane = lane;
		dot.angle = angle;
		(dot.group.lanes[lane] ??= []).push(dot);
	}

	/** After restoring: closes up lanes whose notes have all gone, and sets every orbit. */
	finishRestore(group: Group): void {
		this.dropEmptyLanes(group);
		this.measure(group);
		for (const dot of group.dots) if (Number.isFinite(dot.angle)) this.arriveAt(dot);
	}

	/** Notes may have grown while the map was closed. Gives any that now touch the room they need. */
	uncrowd(group: Group): void {
		const crowded = group.lanes.some((lane, k) => {
			const sorted = [...lane].sort((a, b) => turn(a.angle) - turn(b.angle));
			return sorted.some((a, i) => {
				const b = sorted[(i + 1) % sorted.length]!;
				return a !== b && turn(b.angle - a.angle) * group.laneRadius[k]! < this.dotRadius(a) + this.dotRadius(b) + 2;
			});
		});
		if (!crowded) return;
		this.rebalance(group);
		this.disturb(group, 0.5);
	}

	/** Takes notes out of their folder's lanes. */
	unseat(group: Group, leaving: ReadonlySet<Dot>): void {
		group.lanes = Array.from(group.lanes, (lane) => (lane ?? []).filter((dot) => !leaving.has(dot)));
		this.dropEmptyLanes(group);
		this.measure(group);
	}

	/** Notes that have outgrown their lane send the smallest one outwards. */
	rebalance(group: Group): void {
		this.measure(group);
		for (let k = 0; k < group.lanes.length; k++) {
			const lane = group.lanes[k]!;
			while (lane.length > 1 && this.load(lane) > TAU * group.laneRadius[k]!) {
				const smallest = lane.reduce((a, b) => (b.words < a.words ? b : a));
				lane.splice(lane.indexOf(smallest), 1);
				smallest.lane = k + 1;
				(group.lanes[k + 1] ??= []).push(smallest);
			}
		}
		this.measure(group);
	}

	private load(lane: readonly Dot[]): number {
		let total = 0;
		for (const dot of lane) total += 2 * this.slotOf(dot);
		return total;
	}

	private dropEmptyLanes(group: Group): void {
		// Filled by index, so lanes can be missing altogether.
		group.lanes = Array.from(group.lanes, (lane) => lane ?? []).filter((lane) => lane.length);
		group.lanes.forEach((lane, k) => {
			for (const dot of lane) dot.lane = k;
		});
	}

	private arriveAt(dot: Dot): void {
		dot.orbit = this.orbitFor(dot);
		dot.homeX = dot.group.x + Math.cos(dot.angle) * dot.orbit;
		dot.homeY = dot.group.y + Math.sin(dot.angle) * dot.orbit;
	}

	/** Shares a whole lane out unevenly but fairly. */
	private spreadOut(group: Group, k: number, lane: Dot[]): void {
		const random = randomFrom(hash(`lane:${group.id}:${k}`));
		const shares = lane.map((dot) => this.slotOf(dot) * (0.8 + random() * 0.9));
		const total = shares.reduce((a, b) => a + b, 0);
		let angle = random() * TAU;
		lane.forEach((dot, i) => {
			angle += (shares[i]! / total) * Math.PI;
			dot.angle = angle;
			angle += (shares[i]! / total) * Math.PI;
		});
	}

	private widestGap(lane: readonly Dot[]): number {
		const angles = lane.map((dot) => turn(dot.angle)).sort((a, b) => a - b);
		let best = 0;
		let widest = -1;
		angles.forEach((angle, i) => {
			const gap = (angles[i + 1] ?? angles[0]! + TAU) - angle;
			if (gap > widest) {
				widest = gap;
				best = angle + gap / 2;
			}
		});
		return best;
	}

	// ── Moving ──────────────────────────────────────────────────────────────

	/** Carries every note along its orbit. `pace` is 1 at normal speed and 0 when still. */
	orbit(groups: Iterable<Group>, dt: number, pace: number): void {
		const ease = 1 - Math.exp(-dt / 0.9);
		for (const group of groups) {
			group.lanes.forEach((lane, k) => {
				const speed = (TAU / O.period) * (O.reference / group.laneRadius[k]!) ** O.falloff;
				const step = speed * group.direction * group.pace * pace * dt;
				for (const dot of lane) {
					dot.angle += step;
					dot.orbit += (this.orbitFor(dot) - dot.orbit) * ease;
					dot.homeX = group.x + Math.cos(dot.angle) * dot.orbit;
					dot.homeY = group.y + Math.sin(dot.angle) * dot.orbit;
				}
			});
		}
	}

	/** Eases crowded neighbours apart along their lane, and folders apart from each other. */
	relax(groups: Iterable<Group>, dt: number, limit: number = L.maxSpeed): void {
		if (this.energy <= 0) return;
		const all = [...groups].filter((g) => g.dots.length);
		for (const group of all) {
			if (group.energy <= 0) continue;
			const ease = Math.min(1, group.energy * 1.6) * Math.min(0.4, dt * 5);
			group.lanes.forEach((lane, k) => this.shareLane(lane, group.laneRadius[k]!, ease));
			group.energy = cool(group.energy, dt);
		}
		const ease = Math.min(1, this.energy * 1.6);
		const moves = this.feelGalaxy(all);
		all.forEach((group, i) => {
			const x = moves[i]!.x + group.balanceX;
			const y = moves[i]!.y + group.balanceY;
			const speed = Math.hypot(x, y);
			if (!speed) return;
			const scale = (Math.min(speed, limit) / speed) * ease * dt;
			group.x += x * scale;
			group.y += y * scale;
		});
		this.energy = Math.max(cool(this.energy, dt), ...all.map((g) => g.energy));
		if (this.energy === 0) this.accept(all);
	}

	private shareLane(lane: Dot[], radius: number, ease: number): void {
		if (lane.length < 2) return;
		lane.sort((a, b) => turn(a.angle) - turn(b.angle));
		for (let i = 0; i < lane.length; i++) {
			const a = lane[i]!;
			const b = lane[(i + 1) % lane.length]!;
			const gap = turn(b.angle - a.angle);
			const short = (this.slotOf(a) + this.slotOf(b)) / radius - gap;
			if (short <= 0) continue;
			a.angle -= short * 0.5 * ease;
			b.angle += short * 0.5 * ease;
		}
	}

	// ── Folders ─────────────────────────────────────────────────────────────

	/** Finds a clear spot for a new folder, as close to the middle of the map as possible. */
	placeGroup(group: Group, others: Iterable<Group>): void {
		const settled = [...others].filter((o) => o !== group && o.placed);
		const random = randomFrom(hash(`place:${group.id}`));
		const start = random() * TAU;
		for (let distance = settled.length ? group.reach * 0.5 : 0; ; distance += 14) {
			for (let i = 0; i < 20; i++) {
				const a = start + (i / 20) * TAU;
				const x = Math.cos(a) * distance;
				const y = (Math.sin(a) * distance) / Math.sqrt(L.flatten);
				const clear = settled.every((o) => {
					const apart = this.apart(o, group);
					return (o.x - x) ** 2 + (o.y - y) ** 2 >= apart * apart;
				});
				if (!clear) continue;
				group.x = x;
				group.y = y;
				group.placed = true;
				return;
			}
		}
	}

	/** Takes where every folder is now as settled, so it only moves when something around it changes. */
	accept(groups: Iterable<Group>): void {
		const all = [...groups].filter((g) => g.dots.length);
		this.feelGalaxy(all).forEach((move, i) => {
			all[i]!.balanceX = -move.x;
			all[i]!.balanceY = -move.y;
		});
	}

	/** How far apart two folders' centres like to be. */
	private apart(a: Group, b: Group): number {
		const reach = a.reach + b.reach;
		return reach + (L.clusterGap * 0.5 * (a.roominess + b.roominess) + reach * L.gapShare) * this.options.clusterSpacing;
	}

	/** Works out which way each folder is being drawn. */
	private feelGalaxy(groups: Group[]): { x: number; y: number }[] {
		const moves = groups.map((g) => {
			const pull = L.clusterPull * Math.min(1, L.pullReach / (Math.hypot(g.x, g.y) || 1));
			return { x: -g.x * pull, y: -g.y * pull * L.flatten };
		});
		for (let i = 0; i < groups.length; i++) {
			for (let j = i + 1; j < groups.length; j++) {
				const a = groups[i]!;
				const b = groups[j]!;
				const dx = a.x - b.x;
				const dy = a.y - b.y;
				const want = this.apart(a, b);
				const d2 = dx * dx + dy * dy;
				if (d2 >= want * want) continue;
				const d = Math.sqrt(d2) || 1e-3;
				const push = (L.clusterSeparate * (want - d)) / d;
				// The bigger folder gives way less.
				const share = b.reach / (a.reach + b.reach || 1);
				moves[i]!.x += dx * push * share;
				moves[i]!.y += dy * push * share;
				moves[j]!.x -= dx * push * (1 - share);
				moves[j]!.y -= dy * push * (1 - share);
			}
		}
		return moves;
	}
}

/** An angle brought into the range 0 to one full turn. */
function turn(angle: number): number {
	const t = angle % TAU;
	return t < 0 ? t + TAU : t;
}

function cool(energy: number, dt: number): number {
	const next = energy * Math.exp(-dt / L.cooling);
	return next < L.restEnergy ? 0 : next;
}
