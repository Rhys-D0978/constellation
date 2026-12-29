import assert from "node:assert/strict";
import { test } from "node:test";
import { Camera } from "../src/engine/camera.ts";
import { Gestures } from "../src/engine/gestures.ts";
import { SpatialGrid } from "../src/engine/grid.ts";
import { Layout } from "../src/engine/layout.ts";
import { Dot, Group } from "../src/engine/model.ts";
import { Physics, type CursorField } from "../src/engine/physics.ts";
import { Selection } from "../src/engine/selection.ts";
import { DEFAULT_SETTINGS, sanitizeSettings } from "../src/engine/settings.ts";
import { countWords, radiusOf } from "../src/engine/words.ts";

const note = (i: number, group = "A", words = 300) => ({ id: `${group}/${i}.md`, title: `${i}`, group, subgroup: "", words });

function cluster(count: number, id = "A"): Group {
	const group = new Group(id);
	for (let i = 0; i < count; i++) {
		const dot = new Dot(note(i, id, (i * 97) % 1500));
		dot.group = group;
		group.dots.push(dot);
	}
	return group;
}

function settle(layout: Layout, groups: Group[]): void {
	for (const group of groups) {
		layout.seat(group, group.dots);
		if (!group.placed) layout.placeGroup(group, groups);
		layout.disturb(group, 1);
	}
	for (let i = 0; i < 2000 && layout.settling; i++) layout.relax(groups, 1 / 30, 600);
}

test("words: frontmatter is left out", () => {
	assert.equal(countWords("---\ntags: [a, b]\n---\n\n# Hello there\n\nIt’s a well-known note."), 6);
	assert.equal(countWords("---\r\na: b\r\n---\r\none two"), 2);
	assert.equal(countWords("---\n---\none"), 1);
	assert.equal(countWords(""), 0);
	assert.equal(countWords("one\n\n---\n\ntwo\n\n---\n\nthree"), 3, "a rule in the body is not frontmatter");
	assert.equal(countWords("日本語 text"), 4);
	assert.equal(countWords("naïve café"), 2);
});

test("size: always grows, never dominates", () => {
	let last = 0;
	for (const words of [0, 10, 100, 1000, 5000, 50_000, 1_000_000]) {
		const r = radiusOf(words);
		assert.ok(r > last);
		last = r;
	}
	assert.ok(last <= 7.2);
	assert.ok(radiusOf(40_000) / radiusOf(4_000) < 1.3);
});

test("settings: bad data becomes sensible", () => {
	assert.deepEqual(sanitizeSettings(null), DEFAULT_SETTINGS);
	assert.deepEqual(sanitizeSettings({ dotSize: "big", glow: NaN }), DEFAULT_SETTINGS);
	assert.equal(sanitizeSettings({ holdMs: 99_999 }).holdMs, 1000);
});

test("grid: finds exactly the points brute force finds", () => {
	const points = Array.from({ length: 800 }, (_, i) => ({ x: Math.sin(i * 12.9) * 900, y: Math.cos(i * 78.2) * 900 }));
	const grid = new SpatialGrid();
	grid.build(points.length, 40, (i) => points[i]!.x, (i) => points[i]!.y);
	for (const reach of [15, 90, 5000]) {
		const found: number[] = [];
		grid.near(100, -50, reach, (i) => {
			if (Math.hypot(points[i]!.x - 100, points[i]!.y + 50) < reach) found.push(i);
		});
		const expected = points.flatMap((p, i) => (Math.hypot(p.x - 100, p.y + 50) < reach ? [i] : []));
		assert.deepEqual(found.sort((a, b) => a - b), expected);
	}
});

test("orbits: notes never touch each other, their centre or another folder, all the way round", () => {
	const layout = new Layout({ dotSize: 1, gravity: 1, clusterSpacing: 1 });
	const groups = [cluster(120, "Big"), cluster(23, "Mid"), cluster(5, "Small"), cluster(1, "One"), cluster(3, "")];
	settle(layout, groups);
	assert.equal(layout.settling, false);
	const dots = groups.flatMap((g) => g.dots);
	for (let minute = 0; minute < 40; minute++) {
		for (let i = 0; i < 6; i++) layout.orbit(groups, 1.7, 1);
		for (let i = 0; i < dots.length; i++) {
			const a = dots[i]!;
			const fromCentre = Math.hypot(a.homeX - a.group.x, a.homeY - a.group.y);
			assert.ok(fromCentre - radiusOf(a.words) > layout.hubRadius(a.group) + 10, `${a.id} is too close to its centre`);
			for (let j = i + 1; j < dots.length; j++) {
				const b = dots[j]!;
				const gap = Math.hypot(a.homeX - b.homeX, a.homeY - b.homeY) - radiusOf(a.words) - radiusOf(b.words);
				assert.ok(gap > 1, `${a.id} and ${b.id} are ${gap} apart`);
				if (a.group !== b.group) assert.ok(gap > 15, `${a.id} and ${b.id} are in different folders but ${gap} apart`);
			}
		}
	}
	assert.ok(groups[0]!.reach > groups[1]!.reach && groups[1]!.reach > groups[2]!.reach, "bigger folders take more room");
});

test("orbits: a centre is always bigger than its largest note", () => {
	const layout = new Layout({ dotSize: 1, gravity: 1, clusterSpacing: 1 });
	const group = new Group("One");
	const dot = new Dot(note(1, "One", 1_000_000));
	dot.group = group;
	group.dots.push(dot);
	assert.ok(layout.hubRadius(group) > radiusOf(dot.words) * 1.3);
	dot.words = 0;
	assert.ok(layout.hubRadius(group) > radiusOf(0) * 3);
});

test("orbits: adding, growing and removing a note leaves the rest almost where they were", () => {
	const layout = new Layout({ dotSize: 1, gravity: 1, clusterSpacing: 1 });
	const groups = [cluster(40, "A"), cluster(20, "B")];
	settle(layout, groups);
	layout.orbit(groups, 0, 0);
	const others = groups.flatMap((g) => g.dots);
	const calm = (what: string) => {
		const before = others.map((d) => [d.homeX, d.homeY] as const);
		return () => {
			while (layout.settling) {
				layout.relax(groups, 1 / 60);
				layout.orbit(groups, 1 / 60, 0);
			}
			const moved = others.map((d, i) => Math.hypot(d.homeX - before[i]![0], d.homeY - before[i]![1]));
			const average = moved.reduce((a, b) => a + b) / moved.length;
			assert.ok(average < 5, `${what}: average move ${average}`);
		};
	};
	const A = groups[0]!;
	const fresh = new Dot(note(999, "A"));
	fresh.group = A;
	let done = calm("adding");
	A.dots.push(fresh);
	layout.seat(A, [fresh]);
	layout.disturb(A, 0.6);
	done();
	assert.equal(A.lanes.flat().length, 41);

	done = calm("growing");
	fresh.words = 6000;
	layout.disturb(A, 0.4);
	layout.rebalance(A);
	done();
	assert.equal(A.lanes.flat().length, 41);

	done = calm("removing");
	layout.unseat(A, new Set([fresh]));
	A.dots = A.dots.filter((d) => d !== fresh);
	layout.disturb(A, 0.4);
	done();
	assert.equal(A.lanes.flat().length, 40);
});

test("orbits: saved places are restored exactly", () => {
	const layout = new Layout({ dotSize: 1, gravity: 1, clusterSpacing: 1 });
	const group = cluster(30);
	settle(layout, [group]);
	layout.orbit([group], 0, 0);
	const copy = cluster(30);
	copy.x = group.x;
	copy.y = group.y;
	copy.dots.forEach((dot, i) => layout.restore(dot, group.dots[i]!.lane, group.dots[i]!.angle));
	layout.finishRestore(copy);
	copy.dots.forEach((dot, i) => {
		const was = group.dots[i]!;
		const target = Math.hypot(dot.homeX - group.x, dot.homeY - group.y);
		assert.ok(Math.abs(target - was.orbit) < 1 && dot.lane === was.lane && dot.angle === was.angle);
	});
});

const quiet: CursorField = { fromX: 0, fromY: 0, toX: 0, toY: 0, presence: 0, speed: 0, zoom: 1 };
const options = { gravity: 1, repulsion: 1, dotSize: 1 };

function lone(x = 0, y = 0): Dot {
	const dot = new Dot(note(1));
	dot.group = new Group("A");
	dot.group.x = 1e6;
	dot.homeX = x;
	dot.homeY = y;
	dot.radius = 3;
	return dot;
}

/** Sweeps a cursor past a dot at a given frame rate and returns its path, sampled every tenth of a second. */
function sweep(fps: number): number[] {
	const dot = lone(0, 20);
	const grid = new SpatialGrid();
	const physics = new Physics();
	const path: number[] = [];
	for (let frame = 0; frame < fps * 6; frame++) {
		const at = (f: number) => -400 + (f / fps) * 900;
		const here = frame / fps < 0.9;
		grid.build(1, 44, () => dot.homeX + dot.offX, () => dot.homeY + dot.offY);
		const cursor = here ? { ...quiet, fromX: at(frame), toX: at(frame + 1), presence: 1, speed: 900 } : quiet;
		physics.advance([dot], grid, cursor, options, 1 / fps);
		if ((frame + 1) % (fps / 10) === 0) path.push(dot.offY);
	}
	return path;
}

test("physics: the same at 60, 120 and 240 frames a second", () => {
	const paths = [60, 120, 240].map(sweep);
	const peak = Math.max(...paths[1]!);
	assert.ok(peak > 8 && peak < 80, `peak ${peak}`);
	paths[1]!.forEach((y, i) => {
		for (const other of paths) assert.ok(Math.abs(other[i]! - y) < peak * 0.08, `at ${i}: ${other[i]} against ${y}`);
	});
});

test("physics: a pushed dot comes home without bouncing, then sleeps", () => {
	const dot = lone();
	dot.offX = dot.prevX = 40;
	dot.awake = true;
	const grid = new SpatialGrid();
	const physics = new Physics();
	let lowest = 0;
	let frames = 0;
	while (dot.awake && frames++ < 2000) {
		grid.build(1, 44, () => dot.offX, () => dot.offY);
		physics.advance([dot], grid, quiet, options, 1 / 60);
		lowest = Math.min(lowest, dot.offX);
	}
	assert.equal(dot.awake, false);
	assert.ok(lowest > -2, `overshot by ${-lowest}`);
	assert.ok(frames < 60 * 8);
});

test("physics: bigger dots are harder to push", () => {
	const push = (words: number) => {
		const dot = new Dot(note(1, "A", words));
		dot.group = new Group("A");
		dot.group.x = 1e6;
		dot.homeX = 30;
		dot.radius = 3;
		const grid = new SpatialGrid();
		const physics = new Physics();
		for (let i = 0; i < 20; i++) {
			grid.build(1, 44, () => dot.homeX + dot.offX, () => 0);
			physics.advance([dot], grid, { ...quiet, presence: 1, speed: 600 }, options, 1 / 60);
		}
		return dot.offX;
	};
	assert.ok(push(0) > push(4000) * 1.3);
});

function recorder(holdMs = 400) {
	const log: string[] = [];
	const gestures = new Gestures<string>(
		{
			click: (t) => log.push(`click ${t}`),
			hold: (t) => log.push(`hold ${t}`),
			emptyClick: () => log.push("empty"),
			emptyDoubleClick: () => log.push("double"),
			panStart: () => log.push("pan"),
			pan: () => {},
			panEnd: () => log.push("pan end"),
		},
		holdMs,
	);
	return { gestures, log };
}

test("gestures: click, hold and drag are told apart", () => {
	const click = recorder();
	click.gestures.down(0, 0, "a", 0);
	click.gestures.move(3, 2, 50);
	click.gestures.up(3, 2, 399);
	assert.deepEqual(click.log, ["click a"]);

	const hold = recorder();
	hold.gestures.down(0, 0, "a", 0);
	hold.gestures.tick(400);
	hold.gestures.move(60, 0, 500);
	hold.gestures.up(60, 0, 900);
	assert.deepEqual(hold.log, ["hold a"], "releasing after a hold does nothing");

	const late = recorder();
	late.gestures.down(0, 0, "a", 0);
	late.gestures.up(0, 0, 450);
	assert.deepEqual(late.log, ["hold a"], "a hold counts even if no frame was drawn");

	const drag = recorder();
	drag.gestures.down(0, 0, "a", 0);
	drag.gestures.move(30, 0, 100);
	drag.gestures.tick(600);
	drag.gestures.up(30, 0, 700);
	assert.deepEqual(drag.log, ["pan", "pan end"]);
});

test("gestures: empty space", () => {
	const single = recorder();
	single.gestures.down(0, 0, null, 0);
	single.gestures.up(0, 0, 80);
	assert.deepEqual(single.log, []);
	single.gestures.tick(400);
	assert.deepEqual(single.log, ["empty"]);

	const double = recorder();
	double.gestures.down(0, 0, null, 0);
	double.gestures.up(0, 0, 80);
	double.gestures.down(1, 0, null, 220);
	double.gestures.tick(360);
	double.gestures.up(1, 0, 380);
	double.gestures.tick(900);
	assert.deepEqual(double.log, ["double"], "a double-click never counts as an empty click");

	const pan = recorder();
	pan.gestures.down(0, 0, null, 0);
	pan.gestures.move(50, 0, 60);
	pan.gestures.up(50, 0, 90);
	pan.gestures.tick(900);
	assert.deepEqual(pan.log, ["pan", "pan end"], "panning never clears a selection");
});

test("selection: switching fades old lines and grows new ones", () => {
	const [a, b, c] = [lone(0), lone(50), lone(100)];
	const selection = new Selection();
	selection.select(a, new Set([b]));
	for (let i = 0; i < 120; i++) selection.update(1 / 60);
	assert.equal(selection.lines[0]!.reach, 1);
	assert.ok(selection.isLit(b) && !selection.isLit(c));
	selection.select(c, new Set([b]));
	assert.equal(selection.lines.length, 2);
	for (let i = 0; i < 120; i++) selection.update(1 / 60);
	assert.deepEqual(selection.lines.map((l) => [l.from, l.to]), [[c, b]]);
	selection.select(null, undefined);
	for (let i = 0; i < 60; i++) selection.update(1 / 60);
	assert.equal(selection.lines.length, 0);
});

test("camera: zooming keeps the point under the cursor in place", () => {
	const camera = new Camera();
	camera.width = 1000;
	camera.height = 700;
	camera.fit({ minX: -200, minY: -100, maxX: 200, maxY: 100 }, false);
	const wx = camera.worldX(820);
	const wy = camera.worldY(130);
	for (let i = 0; i < 90; i++) {
		if (i % 6 === 0 && i < 40) camera.zoomAt(820, 130, 1.2);
		camera.update(1 / 60);
		assert.ok(Math.abs(camera.screenX(wx) - 820) < 1e-6 && Math.abs(camera.screenY(wy) - 130) < 1e-6);
	}
});

test("grid: impossible positions can't hang it", () => {
	const grid = new SpatialGrid();
	grid.build(3, 40, (i) => i * 10, () => 0);
	for (const far of [1e12, 1e18, 1e300, Infinity]) {
		let visits = 0;
		grid.near(far, -far, 100, () => visits++);
		assert.ok(visits <= 3);
	}
});

test("restoring: notes that grew while the map was closed make room for each other", () => {
	const layout = new Layout({ dotSize: 1, gravity: 1, clusterSpacing: 1 });
	const group = cluster(200);
	settle(layout, [group]);
	const [a, b] = [...group.lanes[2]!].sort((p, q) => (((p.angle % 6.2832) + 6.2832) % 6.2832) - (((q.angle % 6.2832) + 6.2832) % 6.2832));
	b!.angle = a!.angle + 6 / group.laneRadius[2]!;
	a!.words = b!.words = 20_000;
	layout.finishRestore(group);
	layout.accept([group]);
	assert.equal(layout.settling, false);
	layout.uncrowd(group);
	assert.equal(layout.settling, true);
	while (layout.settling) layout.relax([group], 1 / 60);
	layout.orbit([group], 5, 0);
	for (const p of group.dots)
		for (const q of group.dots)
			if (p !== q) assert.ok(Math.hypot(p.homeX - q.homeX, p.homeY - q.homeY) > radiusOf(p.words) + radiusOf(q.words));
	layout.uncrowd(group);
	assert.equal(layout.settling, false, "a comfortable folder is left alone");
});

test("folders: a thousand of them settle quickly", () => {
	const layout = new Layout({ dotSize: 1, gravity: 1, clusterSpacing: 1 });
	const groups = Array.from({ length: 1000 }, (_, i) => cluster(5, `F${i}`));
	let began = performance.now();
	for (const group of groups) {
		layout.seat(group, group.dots);
		layout.placeGroup(group, groups);
		layout.disturb(group, 1);
	}
	const placing = performance.now() - began;
	began = performance.now();
	for (let i = 0; i < 20; i++) layout.relax(groups, 1 / 60);
	const step = (performance.now() - began) / 20;
	console.log(`placing ${placing.toFixed(0)} ms, step ${step.toFixed(2)} ms`);
	assert.ok(step < 8);
});

test("folders: open space between them at every vault size", () => {
	for (const total of [70, 1000, 5000]) {
		const layout = new Layout({ dotSize: 1, gravity: 1, clusterSpacing: 1 });
		const groups = [0.3, 0.19, 0.14, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03, 0.01].map((share, i) => cluster(Math.ceil(total * share), `F${i}`));
		settle(layout, groups);
		for (const a of groups)
			for (const b of groups)
				if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) - a.reach - b.reach > 20, `${total} notes: ${a.id} and ${b.id}`);
	}
});
