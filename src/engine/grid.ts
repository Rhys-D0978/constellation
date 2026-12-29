/** Spatial hash for finding nearby points without comparing every pair. Rebuilding allocates nothing once warm. */
export class SpatialGrid {
	private cell = 1;
	private count = 0;
	private mask = 0;
	private heads = new Int32Array(0);
	private next = new Int32Array(0);
	private cellX = new Int32Array(0);
	private cellY = new Int32Array(0);

	build(count: number, cell: number, x: (i: number) => number, y: (i: number) => number): void {
		this.cell = Math.max(cell, 1e-3);
		this.count = count;
		let size = 64;
		while (size < count * 2) size *= 2;
		if (this.heads.length !== size) this.heads = new Int32Array(size);
		if (this.next.length < count) {
			this.next = new Int32Array(size);
			this.cellX = new Int32Array(size);
			this.cellY = new Int32Array(size);
		}
		this.mask = size - 1;
		this.heads.fill(-1);
		for (let i = 0; i < count; i++) {
			const cx = Math.floor(x(i) / this.cell);
			const cy = Math.floor(y(i) / this.cell);
			const slot = this.slot(cx, cy);
			this.cellX[i] = cx;
			this.cellY[i] = cy;
			this.next[i] = this.heads[slot]!;
			this.heads[slot] = i;
		}
	}

	/** Visits every point whose cell touches the square around (x, y). Callers still check the true distance. */
	near(x: number, y: number, reach: number, visit: (i: number) => void): void {
		const x0 = Math.floor((x - reach) / this.cell);
		const x1 = Math.floor((x + reach) / this.cell);
		const y0 = Math.floor((y - reach) / this.cell);
		const y1 = Math.floor((y + reach) / this.cell);
		// A huge reach covers more cells than there are points: visiting everything is cheaper.
		// Absurdly distant cells can't be counted through one by one, so they go the same way.
		const furthest = Math.max(-x0, x1, -y0, y1);
		if (!(furthest < 2 ** 31) || (x1 - x0 + 1) * (y1 - y0 + 1) > this.count) {
			for (let i = 0; i < this.count; i++) visit(i);
			return;
		}
		for (let cy = y0; cy <= y1; cy++) {
			for (let cx = x0; cx <= x1; cx++) {
				for (let i = this.heads[this.slot(cx, cy)]!; i !== -1; i = this.next[i]!) {
					if (this.cellX[i] === cx && this.cellY[i] === cy) visit(i);
				}
			}
		}
	}

	private slot(cx: number, cy: number): number {
		return ((Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) >>> 0) & this.mask;
	}
}
