import assert from "node:assert/strict";
import { test } from "node:test";
import { Dot } from "../src/engine/model.ts";
import { sanitizeSettings } from "../src/engine/settings.ts";
import { Web } from "../src/engine/web.ts";

const dot = (id: string) => new Dot({ id, title: id, group: "", subgroup: "", words: 10 });
const linked = (...pairs: [Dot, Dot][]) => {
	const map = new Map<Dot, Set<Dot>>();
	for (const [a, b] of pairs) {
		map.set(a, (map.get(a) ?? new Set()).add(b));
		map.set(b, (map.get(b) ?? new Set()).add(a));
	}
	return map;
};
const run = (web: Web, seconds: number, target = 1) => {
	for (let t = 0; t < seconds; t += 1 / 60) web.update(1 / 60, target);
};

test("faint lines: one per linked pair, and at rest once faded in", () => {
	const [a, b, c] = [dot("a"), dot("b"), dot("c")];
	const web = new Web();
	web.refresh(linked([a, b], [b, c]));
	web.refresh(linked([a, b], [b, c]));
	assert.equal(web.threads.length, 2);
	assert.equal(web.animating, true);
	run(web, 1.5);
	assert.equal(web.animating, false);
	assert.ok(web.threads.every((t) => t.life === 1));
});

test("faint lines: a removed link fades away, and one put back mid-fade recovers", () => {
	const [a, b, c] = [dot("a"), dot("b"), dot("c")];
	const web = new Web();
	web.refresh(linked([a, b], [b, c]));
	run(web, 1.5);
	web.refresh(linked([a, b]));
	run(web, 0.5);
	assert.equal(web.threads.length, 2);
	web.refresh(linked([a, b], [b, c]));
	run(web, 1.5);
	assert.equal(web.threads.length, 2);
	assert.ok(web.threads.every((t) => t.life === 1));
	web.refresh(linked([a, b]));
	run(web, 1.5);
	assert.equal(web.threads.length, 1);
	assert.equal(web.animating, false);
});

test("faint lines: step back while a note is selected, then return", () => {
	const web = new Web();
	run(web, 0.6, 0.25);
	assert.ok(web.presence > 0.26);
	assert.equal(web.animating, true, "the map must stay awake until the fade is done");
	run(web, 3, 0.25);
	assert.equal(web.presence, 0.25);
	assert.equal(web.animating, false);
	run(web, 3, 1);
	assert.equal(web.presence, 1);
});

test("faint lines: settings saved before they existed get the default", () => {
	assert.equal(sanitizeSettings({ dotSize: 1.2 }).webOpacity, 0.1);
	assert.equal(sanitizeSettings({ webOpacity: 0 }).webOpacity, 0);
});
