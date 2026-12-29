import { hash, randomFrom } from "./random.ts";
import { sizeOf } from "./words.ts";

/** What the host (Obsidian or the preview) tells the engine about the vault. */
export interface NoteInput {
	/** Vault path. Must be unique. */
	id: string;
	title: string;
	/** Top-level folder, or "" for notes in the vault root. */
	group: string;
	/** Folder inside the top-level folder, or "". Notes that share one sit near each other. */
	subgroup: string;
	words: number;
}

export interface GraphInput {
	notes: NoteInput[];
	/** Pairs of note ids. Direction and duplicates don't matter. */
	links: [string, string][];
}

/** One note. Its position on screen is always home + ambient drift + physical offset. */
export class Dot {
	id: string;
	title: string;
	subgroup: string;
	words: number;
	group!: Group;

	/** Its orbit, owned by the layout: which lane, how far round, and how far out. */
	lane = 0;
	angle = NaN;
	orbit = 0;
	/** Where the orbit puts it right now. */
	homeX = 0;
	homeY = 0;
	/** Slow drift around home. */
	driftX = 0;
	driftY = 0;
	/** Offset from home caused by physics, its velocity, and the previous step for smooth rendering. */
	offX = 0;
	offY = 0;
	velX = 0;
	velY = 0;
	prevX = 0;
	prevY = 0;
	awake = false;
	/** World position being held still under the pointer. */
	held: { x: number; y: number } | null = null;

	/** Position used for drawing and picking. */
	x = 0;
	y = 0;

	/** Eased visual state. */
	radius = 0;
	life = 0;
	lifeDelay = 0;
	dying = false;
	/** 0 to 1: how visible its line to its folder's centre is. Starts again when it changes folder. */
	tie = 1;
	light = 1;
	halo = 0;

	/** Personal character. */
	readonly spread: number;
	/** -1 to 1: how far from the middle of its lane it likes to be. */
	readonly wobble: number;
	readonly phase: readonly number[];

	constructor(note: NoteInput) {
		this.id = note.id;
		this.title = note.title;
		this.subgroup = note.subgroup;
		this.words = note.words;
		const random = randomFrom(hash(note.id));
		const loner = random() < 0.1;
		this.spread = loner ? 2 + random() * 0.7 : 0.38 + 1.35 * random() ** 1.8;
		this.wobble = random() * 2 - 1;
		this.phase = [random() * 6.283, random() * 6.283, random() * 6.283, random() * 6.283, 0.8 + random() * 0.5];
	}

	/** 0 to 1, from word count. */
	get size(): number {
		return sizeOf(this.words);
	}

	/** Larger dots are a little harder to push. */
	get mass(): number {
		return 0.8 + 1.5 * this.size;
	}

	/** Call after giving the dot a new home: keeps it where it was on screen, so it glides there. */
	glideFrom(x: number, y: number): void {
		this.offX += x - this.homeX;
		this.offY += y - this.homeY;
		this.prevX = this.offX;
		this.prevY = this.offY;
		this.awake = true;
	}
}

/** One top-level folder: a bright centre with its notes in lanes around it. */
export class Group {
	id: string;
	x = 0;
	y = 0;
	placed = false;
	/** Cancels the leftover force at rest, so a settled folder only moves when something around it changes. */
	balanceX = 0;
	balanceY = 0;
	dots: Dot[] = [];
	/** Greater than zero while its notes are still making room for each other. */
	energy = 0;

	/** Notes by lane, innermost first, with each lane's distance from the centre and half its width. */
	lanes: Dot[][] = [];
	laneRadius: number[] = [];
	laneHalf: number[] = [];
	/** Distance from the centre to the outer edge. */
	reach = 0;

	driftX = 0;
	driftY = 0;
	/** 1 while orbiting freely, easing to 0 while the pointer is on one of its notes. */
	pace = 1;

	/** Eased look of the centre. */
	radius = 0;
	life = 0;
	light = 1;

	/** Personal character. */
	readonly direction: 1 | -1;
	readonly roominess: number;
	readonly phase: readonly number[];

	constructor(id: string) {
		this.id = id;
		const random = randomFrom(hash(`group:${id}`));
		this.direction = random() < 0.5 ? 1 : -1;
		this.roominess = 0.8 + random() * 0.6;
		this.phase = [random() * 6.283, random() * 6.283, random() * 6.283, random() * 6.283];
	}

	/** How full a lane may get, from 0 to 1. */
	fill(lane: number): number {
		return 0.58 + 0.3 * randomFrom(hash(`fill:${this.id}:${lane}`))();
	}
}
