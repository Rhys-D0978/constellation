import { Camera, type Bounds } from "./camera.ts";
import { Cursor } from "./cursor.ts";
import { Gestures } from "./gestures.ts";
import { SpatialGrid } from "./grid.ts";
import { Labels } from "./labels.ts";
import { Layout } from "./layout.ts";
import { Dot, Group, type GraphInput } from "./model.ts";
import { Physics, drift } from "./physics.ts";
import { Renderer } from "./renderer.ts";
import { Selection, easeOut } from "./selection.ts";
import { type ConstellationSettings } from "./settings.ts";
import { TUNING } from "./tuning.ts";
import { Web } from "./web.ts";
import { radiusOf } from "./words.ts";

/** Resting places, saved so the map looks the same next time. */
export interface SavedLayout {
	version: 2;
	/** Centre of each folder. */
	groups: Record<string, [x: number, y: number]>;
	/** Each note's lane and angle. */
	notes: Record<string, [lane: number, angle: number]>;
}

export interface ConstellationOptions {
	settings: ConstellationSettings;
	/** Title of the centre for notes that aren't in a folder. */
	rootName: string;
	layout?: SavedLayout | null;
	onOpen(noteId: string): void;
	/** The layout changed and has come to rest: a good time to save it. */
	onSettled?(): void;
}

const LAYOUT_STEP = 1 / 60;
/** Frame interval while Obsidian is visible but not the focused window. */
const BACKGROUND_INTERVAL = 1000 / 30;

/** Ties everything together: owns the canvas, the notes and the animation loop. */
export class Constellation {
	private readonly host: HTMLElement;
	private readonly win: Window;
	private readonly options: ConstellationOptions;
	private settings: ConstellationSettings;

	private readonly renderer: Renderer;
	private readonly labels: Labels;
	private readonly camera = new Camera();
	private readonly cursor = new Cursor();
	private readonly physics = new Physics();
	private readonly grid = new SpatialGrid();
	private readonly layout: Layout;
	private readonly selection = new Selection();
	private readonly web = new Web();
	private readonly gestures: Gestures<Dot>;

	private dots: Dot[] = [];
	private readonly byId = new Map<string, Dot>();
	private readonly groups = new Map<string, Group>();
	/** Folders with no notes left, while their centres fade. */
	private fading: Group[] = [];
	private neighbours = new Map<Dot, Set<Dot>>();

	private hovered: Dot | null = null;
	private hoveredFor = 0;

	private started = false;
	private frameId = 0;
	private lastFrame = 0;
	private time = 0;
	private layoutCarry = 0;
	private layoutChanged = false;
	/** The map has changed shape since the camera last checked that it all fits. */
	private outgrown = false;
	private busyUntil = 0;
	private inView = true;
	/** Device pixels per CSS pixel that the canvas is currently sized for. */
	private ratio = 0;
	private readonly observers: { disconnect(): void }[] = [];
	private readonly abort = new AbortController();

	/** Smoothed cost of a frame in milliseconds, for testing. */
	frameCost = 0;

	constructor(host: HTMLElement, options: ConstellationOptions) {
		this.host = host;
		this.options = options;
		this.settings = { ...options.settings };
		this.win = host.ownerDocument.defaultView ?? window;
		host.classList.add("constellation-map");

		const canvas = host.ownerDocument.createElement("canvas");
		canvas.setAttribute("role", "img");
		canvas.setAttribute("aria-label", "Map of notes. Each dot is a note, grouped by folder.");
		host.append(canvas);
		try {
			this.renderer = new Renderer(canvas, () => this.wake());
		} catch (error) {
			canvas.remove();
			throw error;
		}
		this.labels = new Labels(host, options.rootName);
		this.layout = new Layout(this.settings);

		this.gestures = new Gestures<Dot>(
			{
				click: (dot) => options.onOpen(dot.id),
				hold: (dot) => this.selection.select(dot, this.neighbours.get(dot)),
				emptyClick: () => this.selection.select(null, undefined),
				emptyDoubleClick: () => this.fit(),
				panStart: () => this.camera.halt(),
				pan: (dx, dy) => this.camera.panBy(dx, dy),
				panEnd: (vx, vy) => this.camera.glide(vx, vy),
			},
			this.settings.holdMs,
		);

		this.listen(canvas);
		this.resize();
		this.wake();
	}

	// ── What the host can do ────────────────────────────────────────────────

	/** Brings the map in step with the vault. Only what changed is animated; everything else stays put. */
	setGraph(graph: GraphInput): void {
		const first = !this.started;
		const saved = first && this.options.layout?.version === 2 ? this.options.layout : null;
		const seen = new Set<string>();
		const arrivals: Dot[] = [];
		const movers = new Map<Dot, string>();

		for (const note of graph.notes) {
			seen.add(note.id);
			const dot = this.byId.get(note.id);
			if (!dot) {
				const fresh = new Dot(note);
				this.byId.set(note.id, fresh);
				this.join(fresh, note.group);
				arrivals.push(fresh);
				continue;
			}
			dot.title = note.title;
			dot.subgroup = note.subgroup;
			if (dot.words !== note.words) {
				const growth = Math.abs(radiusOf(note.words) - radiusOf(dot.words));
				dot.words = note.words;
				if (growth > 0.02) this.layout.disturb(dot.group, Math.min(0.5, 0.1 + growth * 0.15));
			}
			if (dot.group.id !== note.group) movers.set(dot, note.group);
		}

		const gone = [...this.byId.values()].filter((dot) => !seen.has(dot.id));
		this.leave([...movers.keys(), ...gone]);
		for (const dot of gone) this.remove(dot);
		for (const [dot, group] of movers) {
			this.join(dot, group);
			dot.angle = NaN;
			dot.tie = 0;
		}
		this.retireEmpty();
		if (movers.size) {
			const before = [...movers.keys()].map((dot) => ({ dot, x: dot.homeX, y: dot.homeY }));
			this.seat([...movers.keys()]);
			for (const { dot, x, y } of before) dot.glideFrom(x, y);
		}
		for (const group of this.groups.values()) if (group.energy > 0) this.layout.rebalance(group);

		this.connect(graph.links);
		this.arrive(arrivals, saved ?? null, first);
		if (first && graph.notes.length) this.start(saved ?? null);
		this.wake();
	}

	/** Tells the map a note moved, so its dot travels instead of being replaced. */
	rename(from: string, to: string): void {
		const dot = this.byId.get(from);
		if (!dot || this.byId.has(to)) return;
		this.byId.delete(from);
		dot.id = to;
		this.byId.set(to, dot);
	}

	/** Same for a top-level folder: its cluster keeps its place. */
	renameGroup(from: string, to: string): void {
		const group = this.groups.get(from);
		if (!group || this.groups.has(to)) return;
		this.groups.delete(from);
		group.id = to;
		this.groups.set(to, group);
	}

	setSettings(settings: ConstellationSettings): void {
		const before = this.settings;
		this.settings = { ...settings };
		this.layout.options = this.settings;
		this.gestures.holdMs = settings.holdMs;
		if (before.dotSize !== settings.dotSize || before.gravity !== settings.gravity || before.clusterSpacing !== settings.clusterSpacing) {
			this.layout.reshape(this.groups.values());
			this.layoutChanged = true;
		}
		this.wake();
	}

	/** Moves the camera so every dot is in view. */
	fit(smooth = true): void {
		if (!this.dots.length) return;
		this.camera.fit(this.bounds(), smooth);
		this.wake();
	}

	saveLayout(): SavedLayout {
		const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
		const groups = [...this.groups.values()].filter((group) => group.dots.length);
		// fromEntries, because a folder may be called anything, even "__proto__".
		return {
			version: 2,
			groups: Object.fromEntries(groups.map((g) => [g.id, [round(g.x, 1), round(g.y, 1)]])),
			notes: Object.fromEntries([...this.byId.values()].map((d) => [d.id, [d.lane, round(d.angle % (Math.PI * 2), 4)]])),
		};
	}

	/** Read-only view of the map's state, for tests and the preview. */
	inspect() {
		return {
			dots: this.dots as readonly Dot[],
			groups: [...this.groups.values()] as readonly Group[],
			camera: this.camera as Readonly<Camera>,
			selected: this.selection.dot?.id ?? null,
			lines: this.selection.lines.length,
			threads: this.web.threads.length,
			hovered: this.hovered?.id ?? null,
			awake: this.physics.awakeCount,
			settling: this.layout.settling,
			frameCost: this.frameCost,
			running: this.frameId !== 0,
		};
	}

	destroy(): void {
		this.abort.abort();
		for (const observer of this.observers) observer.disconnect();
		if (this.frameId) this.win.cancelAnimationFrame(this.frameId);
		this.frameId = -1;
		this.labels.destroy();
		this.renderer.destroy();
		this.renderer.canvas.remove();
		this.host.classList.remove("constellation-map", "is-over-dot", "is-panning");
	}

	// ── Notes ───────────────────────────────────────────────────────────────

	private join(dot: Dot, groupId: string): void {
		let group = this.groups.get(groupId);
		if (!group) {
			group = new Group(groupId);
			this.groups.set(groupId, group);
		}
		group.dots.push(dot);
		dot.group = group;
	}

	/** Takes notes out of their folders, one pass per folder however many are leaving. */
	private leave(dots: readonly Dot[]): void {
		const leaving = new Set(dots);
		for (const group of new Set(dots.map((dot) => dot.group))) {
			this.layout.unseat(group, leaving);
			group.dots = group.dots.filter((dot) => !leaving.has(dot));
			this.layout.disturb(group, 0.4);
		}
	}

	/** Lets the centres of folders with nothing left in them fade away. */
	private retireEmpty(): void {
		for (const group of [...this.groups.values()]) {
			if (group.dots.length) continue;
			this.groups.delete(group.id);
			this.fading.push(group);
		}
	}

	/** Finds an orbit for notes that don't have one, and a spot on the map for folders that don't. */
	private seat(dots: readonly Dot[], energy = 0.6): void {
		const byGroup = new Map<Group, Dot[]>();
		for (const dot of dots) {
			const list = byGroup.get(dot.group);
			if (list) list.push(dot);
			else byGroup.set(dot.group, [dot]);
		}
		// Biggest folders first, so they take the middle of an empty map.
		for (const [group, members] of [...byGroup].sort(([a], [b]) => b.dots.length - a.dots.length)) {
			this.layout.seat(group, members);
			if (!group.placed) this.layout.placeGroup(group, this.groups.values());
			this.layout.disturb(group, energy);
		}
		this.layout.orbit(byGroup.keys(), 0, 0);
	}

	private arrive(arrivals: Dot[], saved: SavedLayout | null, first: boolean): void {
		if (!arrivals.length) return;
		const strangers = saved ? this.restore(arrivals, saved) : arrivals;
		if (strangers.length) {
			this.seat(strangers, first && !saved ? 1 : 0.6);
			this.layoutChanged = true;
		}
		for (const dot of arrivals) {
			if (!first) {
				// Drift in from just outside its orbit.
				dot.offX = dot.prevX = Math.cos(dot.angle) * 34;
				dot.offY = dot.prevY = Math.sin(dot.angle) * 34;
				dot.awake = true;
			}
			dot.radius = this.layout.dotRadius(dot) * (first ? 1 : 0.3);
			dot.light = TUNING.light.note;
			dot.lifeDelay = first ? 0.25 + (dot.phase[0]! / 6.283) * 0.9 : 0;
			dot.x = dot.homeX + dot.offX;
			dot.y = dot.homeY + dot.offY;
			this.dots.push(dot);
		}
	}

	/** Puts saved notes back where they were, and returns the ones it doesn't know. */
	private restore(arrivals: Dot[], saved: SavedLayout): Dot[] {
		for (const group of this.groups.values()) {
			if (!Object.hasOwn(saved.groups, group.id)) continue;
			const spot = saved.groups[group.id]!;
			[group.x, group.y] = spot;
			group.placed = true;
		}
		const strangers: Dot[] = [];
		for (const dot of arrivals) {
			const spot = dot.group.placed && Object.hasOwn(saved.notes, dot.id) ? saved.notes[dot.id] : undefined;
			if (spot) this.layout.restore(dot, spot[0], spot[1]);
			else strangers.push(dot);
		}
		const placed = [...this.groups.values()].filter((group) => group.placed);
		for (const group of placed) this.layout.finishRestore(group);
		this.layout.accept(placed);
		for (const group of placed) this.layout.uncrowd(group);
		return strangers;
	}

	private remove(dot: Dot): void {
		this.byId.delete(dot.id);
		dot.dying = true;
		dot.held = null;
		this.gestures.drop(dot);
		this.layoutChanged = true;
	}

	private connect(links: readonly [string, string][]): void {
		const next = new Map<Dot, Set<Dot>>();
		const add = (a: Dot, b: Dot) => {
			const set = next.get(a);
			if (set) set.add(b);
			else next.set(a, new Set([b]));
		};
		for (const [from, to] of links) {
			const a = this.byId.get(from);
			const b = this.byId.get(to);
			if (!a || !b || a === b) continue;
			add(a, b);
			add(b, a);
		}
		this.neighbours = next;
		this.web.refresh(next);
		if (this.selection.dot) this.selection.refresh(next.get(this.selection.dot));
	}

	/** Opening the map: settle anything new before the first frame, then bring the lights up. */
	private start(saved: SavedLayout | null): void {
		this.started = true;
		const deadline = performance.now() + 350;
		const speed = saved ? 90 : 600;
		while (this.layout.settling && performance.now() < deadline) this.layout.relax(this.groups.values(), 1 / 30, speed);
		this.layout.orbit(this.groups.values(), 0, 0);
		for (const group of this.groups.values()) group.radius = this.layout.hubRadius(group);
		for (const dot of this.dots) {
			dot.x = dot.homeX;
			dot.y = dot.homeY;
		}
		this.camera.fit(this.bounds(), false);
	}

	private bounds(): Bounds {
		const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
		// Whole orbits rather than where notes happen to be, so the view stays steady as they circle.
		for (const { x, y, reach } of this.groups.values()) {
			b.minX = Math.min(b.minX, x - reach);
			b.maxX = Math.max(b.maxX, x + reach);
			b.minY = Math.min(b.minY, y - reach);
			b.maxY = Math.max(b.maxY, y + reach);
		}
		return Number.isFinite(b.minX) ? b : { minX: 0, minY: 0, maxX: 1, maxY: 1 };
	}

	// ── Input ───────────────────────────────────────────────────────────────

	private listen(canvas: HTMLCanvasElement): void {
		const { signal } = this.abort;
		const point = (e: MouseEvent) => {
			const box = canvas.getBoundingClientRect();
			return { x: e.clientX - box.left, y: e.clientY - box.top };
		};
		canvas.addEventListener(
			"pointerdown",
			(e) => {
				if (e.button !== 0 || !e.isPrimary) return;
				const p = point(e);
				this.cursor.at = p;
				this.camera.halt();
				const dot = this.pick(p.x, p.y);
				this.hover(dot);
				this.gestures.down(p.x, p.y, dot, performance.now());
				canvas.setPointerCapture(e.pointerId);
				this.wake();
			},
			{ signal },
		);
		canvas.addEventListener(
			"pointermove",
			(e) => {
				if (!e.isPrimary) return;
				const p = point(e);
				this.cursor.at = p;
				this.gestures.move(p.x, p.y, performance.now());
				this.wake();
			},
			{ signal },
		);
		canvas.addEventListener(
			"pointerup",
			(e) => {
				if (e.button !== 0 || !e.isPrimary) return;
				const p = point(e);
				this.gestures.up(p.x, p.y, performance.now());
				if (e.pointerType !== "mouse") this.cursor.at = null;
				this.wake();
			},
			{ signal },
		);
		canvas.addEventListener("pointercancel", () => this.gestures.cancel(), { signal });
		canvas.addEventListener(
			"pointerleave",
			() => {
				this.cursor.at = null;
				this.wake();
			},
			{ signal },
		);
		canvas.addEventListener(
			"wheel",
			(e) => {
				e.preventDefault();
				const p = point(e);
				const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? this.camera.height : 1;
				const delta = Math.max(-240, Math.min(240, e.deltaY * unit));
				// Pinching on a trackpad arrives as ctrl + small wheel steps.
				this.camera.zoomAt(p.x, p.y, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0018)));
				this.wake();
			},
			{ signal, passive: false },
		);
		this.win.addEventListener("blur", () => this.gestures.cancel(), { signal });
		this.win.addEventListener("focus", () => this.wake(), { signal });
		this.host.ownerDocument.addEventListener("visibilitychange", () => this.wake(), { signal });

		const { ResizeObserver, IntersectionObserver } = this.win as Window & typeof globalThis;
		const size = new ResizeObserver(() => {
			this.resize();
			this.wake();
		});
		size.observe(this.host);
		// Also reports a change of display scale while the map is asleep.
		size.observe(canvas, { box: "device-pixel-content-box" });
		const sight = new IntersectionObserver((entries) => {
			this.inView = entries[entries.length - 1]!.isIntersecting;
			if (this.inView) this.wake();
		});
		sight.observe(this.host);
		this.observers.push(size, sight);
	}

	private resize(): void {
		const width = this.host.clientWidth;
		const height = this.host.clientHeight;
		if (!width || !height) return;
		const changed = width !== this.camera.width || height !== this.camera.height;
		this.camera.width = width;
		this.camera.height = height;
		this.ratio = this.win.devicePixelRatio;
		this.renderer.resize(width, height, this.ratio || 1);
		if (changed && this.started && this.camera.fitted) this.camera.fit(this.bounds(), false);
	}

	private radiusOnScreen(dot: Dot): number {
		return Math.max(0.8, dot.radius * this.camera.dotScale);
	}

	/** The dot at a screen position. Small dots get a generous target. */
	private pick(sx: number, sy: number, slop = 10): Dot | null {
		const { camera } = this;
		const wx = camera.worldX(sx);
		const wy = camera.worldY(sy);
		const largest = TUNING.size.max * this.settings.dotSize * camera.dotScale;
		let best: Dot | null = null;
		let bestEdge = slop;
		this.grid.near(wx, wy, (largest + slop) / camera.zoom, (i) => {
			const dot = this.dots[i];
			if (!dot || dot.dying) return;
			const edge = Math.hypot(dot.x - wx, dot.y - wy) * camera.zoom - this.radiusOnScreen(dot);
			if (edge < bestEdge) {
				bestEdge = edge;
				best = dot;
			}
		});
		return best;
	}

	/** The disturbed dot that belongs at a screen position, even if it has just been nudged away from it. */
	private pickByHome(sx: number, sy: number): Dot | null {
		const { camera } = this;
		const wx = camera.worldX(sx);
		const wy = camera.worldY(sy);
		let best: Dot | null = null;
		let nearest = 18 / camera.zoom;
		this.grid.near(wx, wy, TUNING.cursor.maxCarry / camera.zoom, (i) => {
			const dot = this.dots[i];
			if (!dot?.awake || dot.dying) return;
			const d = Math.hypot(dot.homeX + dot.driftX - wx, dot.homeY + dot.driftY - wy);
			if (d < nearest) {
				nearest = d;
				best = dot;
			}
		});
		return best;
	}

	/** Catches the dot under the pointer and holds it still, letting go of the previous one. */
	private hover(dot: Dot | null): void {
		if (dot === this.hovered) return;
		if (this.hovered) this.hovered.held = null;
		this.hovered = dot;
		this.hoveredFor = 0;
		if (dot) {
			dot.held = { x: dot.x, y: dot.y };
			if (this.cursor.at && !this.gestures.pressed) {
				// If the pointer is over the dot's resting place, let it slide back there first.
				const { camera } = this;
				const { x, y } = this.cursor.at;
				const home = { x: dot.homeX + dot.driftX, y: dot.homeY + dot.driftY };
				const away = (p: { x: number; y: number }) => Math.hypot(camera.screenX(p.x) - x, camera.screenY(p.y) - y);
				if (away(home) < away(dot)) dot.held = home;
			}
			dot.awake = true;
		}
	}

	private updateHover(dt: number): void {
		const { at, speed } = this.cursor;
		const pressed = this.gestures.pressed;
		if (pressed) this.hover(pressed);
		else if (!at || this.gestures.panning) this.hover(null);
		else {
			// Sweeping past shouldn't snag dots. Slowing down near one means it's wanted.
			let dot = this.pick(at.x, at.y, speed > 250 ? 0 : 3);
			if (!dot && speed < 250) dot = this.pickByHome(at.x, at.y);
			dot ??= this.pick(at.x, at.y, speed > 700 ? 0 : speed > 250 ? 6 : 14);
			if (!dot && this.hovered && !this.hovered.dying) {
				const reach = this.radiusOnScreen(this.hovered) + 20;
				const away = Math.hypot(this.camera.screenX(this.hovered.x) - at.x, this.camera.screenY(this.hovered.y) - at.y);
				if (away < reach && speed < 700) dot = this.hovered;
			}
			this.hover(dot);
		}
		if (this.hovered) this.hoveredFor += dt;
		this.host.classList.toggle("is-over-dot", this.hovered !== null);
		this.host.classList.toggle("is-panning", this.gestures.panning);
	}

	// ── The loop ────────────────────────────────────────────────────────────

	private get visible(): boolean {
		return this.inView && !this.host.ownerDocument.hidden && this.camera.width > 1;
	}

	/** Makes sure the loop is running, and keeps it running for a moment. */
	private wake(): void {
		this.busyUntil = performance.now() + 600;
		if (this.frameId === 0 && this.visible) {
			this.lastFrame = 0;
			this.frameId = this.win.requestAnimationFrame(this.frame);
		}
	}

	private readonly frame = (now: number): void => {
		if (this.frameId === -1) return;
		this.frameId = 0;
		if (!this.visible) return; // Fully stopped until it is seen again.
		this.frameId = this.win.requestAnimationFrame(this.frame);

		const since = this.lastFrame ? now - this.lastFrame : 1000 / 60;
		if (this.lastFrame && !this.cursor.at && !this.host.ownerDocument.hasFocus() && since < BACKGROUND_INTERVAL - 2) return;
		this.lastFrame = now;

		const began = performance.now();
		if (this.win.devicePixelRatio !== this.ratio) this.resize();
		this.update(Math.min(Math.max(since, 0), 100) / 1000);
		this.draw();
		this.frameCost += (performance.now() - began - this.frameCost) * 0.08;

		if (this.settings.ambient === 0 && !this.busy) {
			// Nothing is moving, so there is nothing to draw until something happens.
			this.win.cancelAnimationFrame(this.frameId);
			this.frameId = 0;
		}
	};

	private get busy(): boolean {
		return (
			performance.now() < this.busyUntil ||
			this.layout.settling ||
			this.camera.moving ||
			this.gestures.active ||
			this.cursor.felt ||
			this.selection.animating ||
			this.web.animating ||
			this.physics.awakeCount > (this.hovered ? 1 : 0) ||
			this.fading.length > 0 ||
			this.dots.some((d) => d.dying || d.life < 1 || d.tie < 1)
		);
	}

	private update(dt: number): void {
		const { camera, cursor, gestures, settings } = this;
		this.time += dt;
		gestures.tick(performance.now());
		camera.update(dt);
		cursor.update(dt, camera, gestures.panning || gestures.pressed !== null);
		this.index();
		this.updateHover(dt);
		this.settle(dt);
		// Never shift the view under a pointer that's being used: it could be about to click something.
		if (this.outgrown && !cursor.felt && !camera.moving) {
			this.outgrown = false;
			if (camera.fitted) this.follow();
		}

		this.carryAlong(dt);
		drift(this.groups.values(), this.time, settings.ambient);
		const blend = this.physics.advance(this.dots, this.grid, cursor, settings, dt);
		this.selection.update(dt);
		this.web.update(dt, this.selection.dot ? TUNING.web.withSelection : 1);
		this.animate(dt, blend);
	}

	/** Records where every dot is, for finding neighbours and picking. */
	private index(): void {
		this.grid.build(this.dots.length, 44, (i) => this.dots[i]!.x, (i) => this.dots[i]!.y);
	}

	private settle(dt: number): void {
		if (!this.layout.settling) {
			if (this.layoutChanged) {
				this.layoutChanged = false;
				this.options.onSettled?.();
			}
			return;
		}
		this.layoutChanged = true;
		this.layoutCarry = Math.min(this.layoutCarry + dt, 3 * LAYOUT_STEP);
		while (this.layoutCarry >= LAYOUT_STEP) {
			this.layoutCarry -= LAYOUT_STEP;
			this.layout.relax(this.groups.values(), LAYOUT_STEP);
		}
		this.outgrown = true;
	}

	/** Moves notes along their orbits. A folder waits while one of its notes is under the pointer. */
	private carryAlong(dt: number): void {
		const ease = 1 - Math.exp(-dt / 0.35);
		for (const group of this.groups.values()) group.pace += ((this.hovered?.group === group ? 0 : 1) - group.pace) * ease;
		this.layout.orbit(this.groups.values(), dt, this.settings.ambient);
	}

	/** While the user hasn't moved the camera, keep a changing map comfortably in view. */
	private follow(): void {
		const target = new Camera();
		target.width = this.camera.width;
		target.height = this.camera.height;
		target.fit(this.bounds(), false);
		const off = Math.hypot(target.x - this.camera.x, target.y - this.camera.y) * target.zoom;
		if (off > 30 || Math.abs(Math.log(target.zoom / this.camera.zoom)) > 0.04) this.camera.fit(this.bounds(), true);
	}

	private animate(dt: number, blend: number): void {
		const grow = 1 - Math.exp(-dt / 0.7);
		const glow = 1 - Math.exp(-dt / 0.2);
		const { selection, gestures } = this;
		// The halo stirs a little before the hold completes, so a hold feels acknowledged.
		const progress = Math.max(0, (gestures.progress(performance.now()) - 0.3) / 0.7);
		let gone = false;

		for (const dot of this.dots) {
			if (dot.dying) {
				dot.life -= dt / 0.9;
				if (dot.life <= 0) gone = true;
			} else if (dot.lifeDelay > 0) dot.lifeDelay -= dt;
			else if (dot.life < 1) dot.life = Math.min(1, dot.life + dt / 1.5);

			if (dot.tie < 1) dot.tie = Math.min(1, dot.tie + dt / 1.2);
			const radius = dot.dying ? 0 : this.layout.dotRadius(dot);
			dot.radius += (radius - dot.radius) * grow;
			dot.light += (this.lightFor(dot) - dot.light) * glow;
			const halo = dot === selection.dot ? 1 : dot === gestures.pressed ? progress * 0.45 : 0;
			dot.halo += (halo - dot.halo) * glow;
			if (dot.halo < 0.004) dot.halo = 0;

			dot.x = dot.homeX + dot.driftX;
			dot.y = dot.homeY + dot.driftY;
			if (dot.awake) {
				dot.x += dot.prevX + (dot.offX - dot.prevX) * blend;
				dot.y += dot.prevY + (dot.offY - dot.prevY) * blend;
			}
		}
		for (const group of this.groups.values()) {
			group.life = Math.min(1, group.life + dt / 1.2);
			group.radius += (this.layout.hubRadius(group) - group.radius) * grow;
			const lit = !selection.dot || group.dots.some((dot) => selection.isLit(dot));
			group.light += ((lit ? 1 : TUNING.light.dimmed) - group.light) * glow;
		}
		for (const group of this.fading) group.life -= dt / 0.9;
		if (this.fading.length) this.fading = this.fading.filter((group) => group.life > 0);
		if (gone) {
			for (const dot of this.dots) if (dot.dying && dot.life <= 0) selection.forget(dot);
			this.web.prune();
			this.dots = this.dots.filter((dot) => !dot.dying || dot.life > 0);
			this.index();
		}
		if (selection.dot?.dying) selection.select(null, undefined);
	}

	private lightFor(dot: Dot): number {
		if (!this.selection.dot) return dot === this.hovered ? 1 : TUNING.light.note;
		return this.selection.isLit(dot) ? 1 : TUNING.light.dimmed;
	}

	/** The faint lines: every link between notes, and every folder's centre to its notes. */
	private drawWeb(): void {
		const { renderer, camera, web, settings } = this;
		const { crowd, thinning, faintest, spoke } = TUNING.web;
		if (settings.webOpacity <= 0) return;
		const total = web.threads.length + this.dots.length;
		const thinned = settings.webOpacity * Math.min(1, (crowd / total) ** thinning);
		const strength = web.presence * Math.max(thinned, Math.min(settings.webOpacity, faintest));
		const { width, height } = camera;
		const line = (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, alpha: number) => {
			if ((x0 < 0 && x1 < 0) || (y0 < 0 && y1 < 0) || (x0 > width && x1 > width) || (y0 > height && y1 > height)) return;
			const dx = x1 - x0;
			const dy = y1 - y0;
			const length = Math.sqrt(dx * dx + dy * dy);
			if (length <= r0 + r1) return;
			const from = r0 / length;
			const to = 1 - r1 / length;
			renderer.line(x0 + dx * from, y0 + dy * from, x0 + dx * to, y0 + dy * to, alpha);
		};
		for (const { a, b, life } of web.threads) {
			const alpha = strength * life * Math.max(0, Math.min(a.life, b.life));
			if (alpha < 0.001) continue;
			line(
				camera.screenX(a.x), camera.screenY(a.y), this.radiusOnScreen(a) + 2,
				camera.screenX(b.x), camera.screenY(b.y), this.radiusOnScreen(b) + 2,
				alpha,
			);
		}
		for (const dot of this.dots) {
			const { group } = dot;
			const alpha = strength * spoke * dot.tie * Math.max(0, Math.min(group.life, dot.life));
			if (alpha < 0.001) continue;
			line(
				camera.screenX(group.x + group.driftX), camera.screenY(group.y + group.driftY), group.radius * camera.dotScale + 2,
				camera.screenX(dot.x), camera.screenY(dot.y), this.radiusOnScreen(dot) + 2,
				alpha,
			);
		}
	}

	private draw(): void {
		const { renderer, camera, selection, settings } = this;
		renderer.begin();
		this.drawWeb();

		for (const line of selection.lines) {
			const { from, to } = line;
			const reach = easeOut(line.reach);
			if (reach <= 0) continue;
			const x0 = camera.screenX(from.x);
			const y0 = camera.screenY(from.y);
			const dx = camera.screenX(to.x) - x0;
			const dy = camera.screenY(to.y) - y0;
			const length = Math.hypot(dx, dy);
			// Lines run from edge to edge with a sliver of space, leaving each dot whole.
			const start = this.radiusOnScreen(from) + 3;
			const end = length - this.radiusOnScreen(to) - 3;
			if (end <= start) continue;
			const tip = start + (end - start) * reach;
			const alpha = settings.connectionOpacity * line.fade * line.fade * Math.min(from.life, to.life);
			renderer.line(
				x0 + (dx / length) * start,
				y0 + (dy / length) * start,
				x0 + (dx / length) * tip,
				y0 + (dy / length) * tip,
				Math.max(0, alpha),
			);
		}

		const margin = 70;
		for (const dot of this.dots) {
			const x = camera.screenX(dot.x);
			const y = camera.screenY(dot.y);
			const radius = this.radiusOnScreen(dot);
			const edge = radius * 3 + margin;
			if (x < -edge || y < -edge || x > camera.width + edge || y > camera.height + edge) continue;
			const life = Math.max(0, dot.life);
			const light = dot.light * life * life * (3 - 2 * life);
			if (light > 0.002) renderer.dot(x, y, radius, light, dot.halo);
		}
		const centres = [...this.groups.values(), ...this.fading];
		for (const group of centres) {
			const life = Math.max(0, group.life);
			const x = camera.screenX(group.x + group.driftX);
			const y = camera.screenY(group.y + group.driftY);
			renderer.dot(x, y, group.radius * camera.dotScale, group.light * life * life * (3 - 2 * life), TUNING.light.hub);
		}
		renderer.end(settings.glow);

		const named = this.hovered && this.hoveredFor > 0.07 ? this.hovered : null;
		this.labels.updateTitles(centres, camera);
		this.labels.updateNote(named, this.hovered ? this.radiusOnScreen(this.hovered) : 0, camera);
	}
}
