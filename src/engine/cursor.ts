import type { Camera } from "./camera.ts";
import type { CursorField } from "./physics.ts";

/** Follows the pointer and works out how strongly it is felt by the map. */
export class Cursor implements CursorField {
	/** Pointer position in CSS pixels, or null when it is elsewhere. */
	at: { x: number; y: number } | null = null;

	fromX = 0;
	fromY = 0;
	toX = 0;
	toY = 0;
	presence = 0;
	speed = 0;
	zoom = 1;
	private stillFor = 0;
	private wasHere = false;
	private sinceMove = 0;

	/** `calm` is true while pressing or panning, when the map should hold steady. */
	update(dt: number, camera: Camera, calm: boolean): void {
		this.zoom = camera.zoom;
		const here = this.at !== null;
		if (this.at) {
			const x = camera.worldX(this.at.x);
			const y = camera.worldY(this.at.y);
			this.fromX = this.wasHere ? this.toX : x;
			this.fromY = this.wasHere ? this.toY : y;
			this.toX = x;
			this.toY = y;
		}
		this.measureSpeed(here ? Math.hypot(this.toX - this.fromX, this.toY - this.fromY) * this.zoom : 0, dt);
		this.stillFor = this.speed < 12 ? this.stillFor + dt : 0;
		this.wasHere = here;

		// A resting cursor slowly stops being an obstacle, so dots drift back within reach and can come to rest.
		const target = !here || this.stillFor > 2.5 ? 0 : calm ? 0.12 : this.stillFor > 0.2 ? 0.22 : 1;
		const pace = target > this.presence ? 0.12 : here && !calm ? 0.45 : 0.15;
		this.presence += (target - this.presence) * (1 - Math.exp(-dt / pace));
		if (!here && this.presence < 0.01) this.presence = 0;
	}

	/** Speed against the map, so panning and zooming don't count as movement. */
	private measureSpeed(distance: number, dt: number): void {
		this.sinceMove += dt;
		// Mice report less often than fast displays refresh. A short gap between reports isn't a stop.
		if (distance === 0 && this.sinceMove < 0.03) return;
		const elapsed = this.sinceMove;
		const speed = elapsed > 0 ? distance / elapsed : 0;
		if (distance > 0) this.sinceMove = 0;
		// Quick to notice slowing down, because that usually means aiming at something.
		const lag = speed < this.speed ? 0.035 : 0.07;
		this.speed += (speed - this.speed) * (1 - Math.exp(-(distance > 0 ? elapsed : dt) / lag));
	}

	get felt(): boolean {
		return this.presence > 0.01;
	}
}
