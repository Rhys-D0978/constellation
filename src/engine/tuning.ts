/**
 * Every hand-tuned number that shapes the look and feel, in one place.
 * "Units" are world units: at zoom 1, one unit is one CSS pixel.
 */
export const TUNING = {
	size: {
		/** Radius in units of an empty note, and the limit a huge note approaches. */
		min: 1.05,
		max: 7.2,
		/** Word count at which the curve starts to flatten. */
		softCap: 3000,
	},

	layout: {
		/** Half the empty space kept between neighbours in a lane, before each dot's own variation. */
		gap: 11,
		/** Root notes sit further apart than notes in folders. */
		rootLooseness: 1.55,
		/** Space between folders, how firmly they separate, and their pull to the middle. */
		clusterGap: 62,
		clusterSeparate: 1.6,
		clusterPull: 0.12,
		/** The pull to the middle stops growing at this distance, so big vaults aren't squashed together. */
		pullReach: 220,
		/** Extra space between bigger folders, as a share of their size. */
		gapShare: 0.06,
		/** The galaxy is flattened vertically so it suits a landscape window. */
		flatten: 1.8,
		/** Seconds for a disturbed layout to cool, and the energy at which it stops. */
		cooling: 1.6,
		restEnergy: 0.03,
		/** Fastest a folder may move while on screen, in units per second. */
		maxSpeed: 46,
	},

	orbit: {
		/** Radius of a folder's centre, from nearly empty to very full. */
		hubMin: 8,
		hubMax: 12.5,
		/** Clear space between the centre and the first lane. The title sits here. */
		clearance: 25,
		/** Space either side of a lane's largest dot. */
		laneGap: 9,
		/** Seconds for one circuit at the reference distance. Further out is slower, as in a real system. */
		period: 130,
		reference: 40,
		falloff: 1.15,
	},

	motion: {
		/** Fixed physics step in seconds, and the most steps allowed in one frame. */
		step: 1 / 120,
		maxSteps: 12,
		/** Spring back to rest: angular frequency (rad/s) and damping ratio (1 = no overshoot). */
		spring: 2.5,
		damping: 0.82,
		/** Beyond this offset the spring stops getting stronger, so long journeys stay graceful. */
		springReach: 90,
		/** Softness of dots bumping into each other. */
		bump: 90,
		bumpPadding: 3,
		/** Offset (units) and speed (units/s) below which a dot goes back to sleep. */
		sleepOffset: 0.03,
		sleepSpeed: 0.05,
	},

	cursor: {
		/** Reach in CSS pixels. */
		radius: 125,
		/** Push from a resting cursor in px/s², and what each px/s of speed adds once it is moving briskly. */
		still: 170,
		moving: 3.3,
		/** Below `brisk` (px/s) the added push tapers off. Above `fastest` it stops growing. */
		brisk: 450,
		fastest: 3000,
		/** Furthest the cursor can carry a dot from home, in CSS pixels. */
		maxCarry: 58,
		/** Fastest the cursor can send a dot, in px/s, so a hard flick never scatters the map. */
		maxSpeed: 210,
		/** A slow cursor doesn't push dots whose resting place is this close, in CSS pixels, so they can be reached. */
		aim: 42,
	},

	ambient: {
		/** Drift of each dot, and of each folder as a whole, in units. */
		dot: 1.1,
		cluster: 2.5,
	},

	web: {
		/** Lines from a folder's centre to its notes, compared with lines between notes. */
		spoke: 0.8,
		/** What's left of the faint lines while a note is selected. */
		withSelection: 0.25,
		/** Beyond this many lines each one gets fainter, so a huge vault doesn't turn to fog. */
		crowd: 700,
		thinning: 0.6,
		/** Thinning stops here, just above what a screen can show. */
		faintest: 0.008,
	},

	light: {
		/** Opacity of dots that are unrelated to the selected one. */
		dimmed: 0.2,
		/** Notes sit a little below full brightness so that centres, and selected notes, stand out. */
		note: 0.84,
		/** Extra glow around a folder's centre. */
		hub: 0.75,
		/** Strength and reach of the glow. */
		glow: 0.36,
		glowReach: 11,
		/** Extra glow on the selected dot. */
		halo: 0.42,
		haloReach: 26,
	},
} as const;
