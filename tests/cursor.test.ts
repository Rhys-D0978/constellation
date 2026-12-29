import assert from "node:assert/strict";
import { test } from "node:test";
import { Camera } from "../src/engine/camera.ts";
import { Cursor } from "../src/engine/cursor.ts";

/** Moves at a steady speed with a given mouse report rate on a 165 Hz display, and returns the speed the map feels. */
function feel(pxPerSecond: number, reportsPerSecond: number): number {
	const camera = new Camera();
	const cursor = new Cursor();
	let total = 0;
	for (let frame = 0; frame < 165; frame++) {
		const reported = Math.floor((frame / 165) * reportsPerSecond) / reportsPerSecond;
		cursor.at = { x: reported * pxPerSecond, y: 0 };
		cursor.update(1 / 165, camera, false);
		if (frame >= 82) total += cursor.speed / 83;
	}
	return total;
}

test("cursor: the push feels the same with a slow or fast mouse", () => {
	for (const rate of [60, 125, 1000]) {
		const felt = feel(900, rate);
		assert.ok(Math.abs(felt - 900) < 110, `${rate} reports a second felt like ${felt}`);
	}
});

test("cursor: stopping is noticed quickly", () => {
	const camera = new Camera();
	const cursor = new Cursor();
	for (let f = 0; f < 60; f++) {
		cursor.at = { x: f * 10, y: 0 };
		cursor.update(1 / 60, camera, false);
	}
	assert.ok(cursor.speed > 500);
	for (let f = 0; f < 10; f++) cursor.update(1 / 60, camera, false);
	assert.ok(cursor.speed < 40, `still ${cursor.speed}`);
});
