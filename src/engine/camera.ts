export interface Bounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

const MAX_ZOOM = 9;

/** Pan, zoom and fit, all eased. World point (x, y) sits in the middle of the view. */
export class Camera {
	x = 0;
	y = 0;
	zoom = 1;
	width = 1;
	height = 1;
	/** True until the user pans or zooms, and again after a fit. The map refits on resize only while true. */
	fitted = true;

	private targetZoom = 1;
	/** Keeps this world point under this screen point while zooming. */
	private anchor: { sx: number; sy: number; wx: number; wy: number } | null = null;
	private flight: { x: number; y: number; zoom: number } | null = null;
	private glideX = 0;
	private glideY = 0;
	private fitZoom = 1;

	/** Dots grow more slowly than the space between them, so zooming in reveals room rather than big discs. */
	get dotScale(): number {
		return this.zoom ** (this.zoom > 1 ? 0.5 : 0.82);
	}

	get moving(): boolean {
		return (
			this.flight !== null ||
			Math.abs(Math.log(this.targetZoom / this.zoom)) > 1e-4 ||
			Math.hypot(this.glideX, this.glideY) > 1
		);
	}

	screenX(wx: number): number {
		return (wx - this.x) * this.zoom + this.width / 2;
	}
	screenY(wy: number): number {
		return (wy - this.y) * this.zoom + this.height / 2;
	}
	worldX(sx: number): number {
		return (sx - this.width / 2) / this.zoom + this.x;
	}
	worldY(sy: number): number {
		return (sy - this.height / 2) / this.zoom + this.y;
	}

	zoomAt(sx: number, sy: number, factor: number): void {
		this.flight = null;
		this.glideX = this.glideY = 0;
		this.fitted = false;
		this.targetZoom = Math.min(MAX_ZOOM, Math.max(this.fitZoom * 0.45, this.targetZoom * factor));
		this.anchor = { sx, sy, wx: this.worldX(sx), wy: this.worldY(sy) };
	}

	panBy(dx: number, dy: number): void {
		this.halt();
		this.fitted = false;
		this.x -= dx / this.zoom;
		this.y -= dy / this.zoom;
	}

	/** Lets a released pan coast to a stop. Velocity in CSS pixels per second. */
	glide(vx: number, vy: number): void {
		const speed = Math.hypot(vx, vy);
		const scale = speed > 2400 ? 2400 / speed : 1;
		this.glideX = vx * scale;
		this.glideY = vy * scale;
	}

	/** Stops all camera movement where it is. */
	halt(): void {
		this.flight = null;
		this.anchor = null;
		this.targetZoom = this.zoom;
		this.glideX = this.glideY = 0;
	}

	fit(bounds: Bounds, smooth: boolean): void {
		const padding = Math.min(90, this.width * 0.1, this.height * 0.1);
		const w = Math.max(bounds.maxX - bounds.minX, 1);
		const h = Math.max(bounds.maxY - bounds.minY, 1);
		const zoom = Math.min((this.width - padding * 2) / w, (this.height - padding * 2) / h, 2);
		this.fitZoom = Math.max(zoom, 0.01);
		this.halt();
		this.fitted = true;
		const target = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2, zoom: this.fitZoom };
		if (smooth) this.flight = target;
		else {
			this.x = target.x;
			this.y = target.y;
			this.zoom = target.zoom;
		}
		this.targetZoom = target.zoom;
	}

	update(dt: number): void {
		if (this.flight) {
			const { x, y, zoom } = this.flight;
			const ease = 1 - Math.exp(-5.5 * dt);
			// Move the view's edges together: ease the zoom in log space and the centre in screen space.
			const next = this.zoom * (zoom / this.zoom) ** ease;
			this.x += (x - this.x) * ease;
			this.y += (y - this.y) * ease;
			this.zoom = next;
			const off = Math.hypot(x - this.x, y - this.y) * zoom;
			if (off < 0.05 && Math.abs(Math.log(zoom / this.zoom)) < 1e-4) {
				this.x = x;
				this.y = y;
				this.zoom = zoom;
				this.flight = null;
			}
			return;
		}
		if (this.targetZoom !== this.zoom) {
			const ease = 1 - Math.exp(-13 * dt);
			const ratio = this.targetZoom / this.zoom;
			this.zoom = Math.abs(Math.log(ratio)) < 1e-4 ? this.targetZoom : this.zoom * ratio ** ease;
			if (this.anchor) {
				this.x = this.anchor.wx - (this.anchor.sx - this.width / 2) / this.zoom;
				this.y = this.anchor.wy - (this.anchor.sy - this.height / 2) / this.zoom;
			}
		}
		if (this.glideX || this.glideY) {
			const friction = 5;
			const distance = (1 - Math.exp(-friction * dt)) / friction;
			this.x -= (this.glideX * distance) / this.zoom;
			this.y -= (this.glideY * distance) / this.zoom;
			const keep = Math.exp(-friction * dt);
			this.glideX *= keep;
			this.glideY *= keep;
			if (Math.hypot(this.glideX, this.glideY) < 1) this.glideX = this.glideY = 0;
		}
	}
}
