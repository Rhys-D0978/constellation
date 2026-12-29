import { TUNING } from "./tuning.ts";

/** Background #080808. */
const BACKGROUND = 8 / 255;

/** Floats per dot: x, y, radius, light, halo. Floats per line: x0, y0, x1, y1, alpha. All in device pixels. */
const STRIDE = 5;

const DOT_VERTEX = `#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec3 dot_;
layout(location=2) in vec2 look;
uniform vec2 view;
uniform vec4 glow; // strength, reach, halo strength, halo reach
out vec2 p;
flat out float radius;
flat out vec2 light;
void main() {
	radius = dot_.z;
	light = look;
	float size = radius + max(glow.y + radius * 2.0, look.y > 0.0 ? glow.w + radius * 2.5 : 0.0) + 1.0;
	p = corner * size;
	vec2 at = (dot_.xy + p) / view * 2.0 - 1.0;
	gl_Position = vec4(at.x, -at.y, 0.0, 1.0);
}`;

const DOT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 p;
flat in float radius;
flat in vec2 light;
uniform vec4 glow;
out vec4 color;
float falloff(float d, float reach) {
	float t = clamp(d / reach, 0.0, 1.0);
	return exp(-3.2 * t) * (1.0 - t) * (1.0 - t);
}
float noise(vec2 at) {
	return fract(52.9829189 * fract(dot(at, vec2(0.06711056, 0.00583715))));
}
void main() {
	float d = length(p);
	float core = clamp(radius + 0.5 - d, 0.0, 1.0);
	float out_ = max(d - radius, 0.0);
	float g = glow.x * falloff(out_, glow.y + radius * 2.0);
	g += light.y * glow.z * falloff(out_, glow.w + radius * 2.5);
	g *= light.x * (1.0 - core);
	// A half-step of noise hides the banding that soft light shows on near-black.
	g += (noise(gl_FragCoord.xy) - 0.5) / 255.0 * clamp(g * 255.0, 0.0, 1.0);
	// The core covers what is behind it; the glow only ever adds light.
	color = vec4(vec3(core * light.x + g), core * light.x);
}`;

const LINE_VERTEX = `#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec4 ends;
layout(location=2) in float alpha_;
uniform vec2 view;
uniform float width;
out float across;
flat out float alpha;
void main() {
	vec2 along = ends.zw - ends.xy;
	float len = max(length(along), 0.001);
	vec2 dir = along / len;
	float half_ = width * 0.5 + 1.0;
	across = corner.y * half_;
	alpha = alpha_;
	vec2 at = ends.xy + dir * (corner.x * 0.5 + 0.5) * len + vec2(-dir.y, dir.x) * across;
	at = at / view * 2.0 - 1.0;
	gl_Position = vec4(at.x, -at.y, 0.0, 1.0);
}`;

const LINE_FRAGMENT = `#version 300 es
precision highp float;
in float across;
flat in float alpha;
uniform float width;
out vec4 color;
void main() {
	float a = alpha * clamp(width * 0.5 + 0.5 - abs(across), 0.0, 1.0);
	color = vec4(a);
}`;

/** A growable list of instances, reused every frame. */
class Batch {
	data = new Float32Array(1024 * STRIDE);
	count = 0;

	push(a: number, b: number, c: number, d: number, e: number): void {
		const at = this.count * STRIDE;
		if (at + STRIDE > this.data.length) {
			const bigger = new Float32Array(this.data.length * 2);
			bigger.set(this.data);
			this.data = bigger;
		}
		this.data[at] = a;
		this.data[at + 1] = b;
		this.data[at + 2] = c;
		this.data[at + 3] = d;
		this.data[at + 4] = e;
		this.count++;
	}
}

interface Program {
	program: WebGLProgram;
	uniform(name: string): WebGLUniformLocation | null;
}

interface Resources {
	dots: Program;
	lines: Program;
	dotArray: WebGLVertexArrayObject;
	lineArray: WebGLVertexArrayObject;
	buffer: WebGLBuffer;
}

/** Draws dots and lines with WebGL. Each kind is a single draw call however many notes there are. */
export class Renderer {
	readonly canvas: HTMLCanvasElement;
	private readonly gl: WebGL2RenderingContext;
	private resources: Resources | null = null;
	private readonly dots = new Batch();
	private readonly lines = new Batch();
	private ratio = 1;

	private readonly onReady: () => void;

	/** `onReady` is called when the graphics card comes back after being lost, and needs a redraw. */
	constructor(canvas: HTMLCanvasElement, onReady: () => void) {
		this.canvas = canvas;
		this.onReady = onReady;
		const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false });
		if (!gl) throw new Error("Constellation needs WebGL 2, which isn't available. Check that hardware acceleration is on.");
		this.gl = gl;
		canvas.addEventListener("webglcontextlost", this.onLost);
		canvas.addEventListener("webglcontextrestored", this.onRestored);
		this.resources = this.create();
	}

	private readonly onLost = (event: Event): void => {
		event.preventDefault();
		this.resources = null;
	};
	private readonly onRestored = (): void => {
		this.resources = this.create();
		this.onReady();
	};

	/** Matches the canvas to real device pixels so dots stay crisp at any display scale. */
	resize(cssWidth: number, cssHeight: number, ratio: number): void {
		this.ratio = ratio;
		const width = Math.max(1, Math.round(cssWidth * ratio));
		const height = Math.max(1, Math.round(cssHeight * ratio));
		if (this.canvas.width !== width) this.canvas.width = width;
		if (this.canvas.height !== height) this.canvas.height = height;
	}

	begin(): void {
		this.dots.count = 0;
		this.lines.count = 0;
	}

	/** Positions and sizes in CSS pixels. */
	dot(x: number, y: number, radius: number, light: number, halo: number): void {
		const r = this.ratio;
		this.dots.push(x * r, y * r, radius * r, light, halo);
	}

	line(x0: number, y0: number, x1: number, y1: number, alpha: number): void {
		const r = this.ratio;
		this.lines.push(x0 * r, y0 * r, x1 * r, y1 * r, alpha);
	}

	end(glowStrength: number): void {
		const { gl, resources, ratio, canvas } = this;
		if (!resources || gl.isContextLost()) return;
		const L = TUNING.light;
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.clearColor(BACKGROUND, BACKGROUND, BACKGROUND, 1);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.bindBuffer(gl.ARRAY_BUFFER, resources.buffer);

		if (this.lines.count) {
			gl.useProgram(resources.lines.program);
			gl.bindVertexArray(resources.lineArray);
			gl.uniform2f(resources.lines.uniform("view"), canvas.width, canvas.height);
			gl.uniform1f(resources.lines.uniform("width"), Math.max(1, ratio));
			this.flush(this.lines);
		}
		if (this.dots.count) {
			gl.useProgram(resources.dots.program);
			gl.bindVertexArray(resources.dotArray);
			gl.uniform2f(resources.dots.uniform("view"), canvas.width, canvas.height);
			gl.uniform4f(resources.dots.uniform("glow"), L.glow * glowStrength, L.glowReach * ratio, L.halo, L.haloReach * ratio);
			this.flush(this.dots);
		}
		gl.bindVertexArray(null);
	}

	private flush(batch: Batch): void {
		const { gl } = this;
		gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.count * STRIDE), gl.STREAM_DRAW);
		gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
	}

	private create(): Resources {
		const { gl } = this;
		const corners = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, corners);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
		const buffer = gl.createBuffer();
		const layout = (first: number, second: number): WebGLVertexArrayObject => {
			const array = gl.createVertexArray();
			gl.bindVertexArray(array);
			gl.bindBuffer(gl.ARRAY_BUFFER, corners);
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
			gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
			gl.enableVertexAttribArray(1);
			gl.vertexAttribPointer(1, first, gl.FLOAT, false, STRIDE * 4, 0);
			gl.vertexAttribDivisor(1, 1);
			gl.enableVertexAttribArray(2);
			gl.vertexAttribPointer(2, second, gl.FLOAT, false, STRIDE * 4, first * 4);
			gl.vertexAttribDivisor(2, 1);
			gl.bindVertexArray(null);
			return array;
		};
		return {
			dots: this.link(DOT_VERTEX, DOT_FRAGMENT),
			lines: this.link(LINE_VERTEX, LINE_FRAGMENT),
			dotArray: layout(3, 2),
			lineArray: layout(4, 1),
			buffer,
		};
	}

	private link(vertex: string, fragment: string): Program {
		const { gl } = this;
		const program = gl.createProgram();
		for (const [type, source] of [
			[gl.VERTEX_SHADER, vertex],
			[gl.FRAGMENT_SHADER, fragment],
		] as const) {
			const shader = gl.createShader(type)!;
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			gl.attachShader(program, shader);
			gl.deleteShader(shader);
		}
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
			const why = gl.getAttachedShaders(program)?.map((s) => gl.getShaderInfoLog(s)).join("\n");
			throw new Error(`Constellation couldn't start its renderer: ${gl.getProgramInfoLog(program)} ${why}`);
		}
		const cache = new Map<string, WebGLUniformLocation | null>();
		return {
			program,
			uniform(name) {
				if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
				return cache.get(name)!;
			},
		};
	}

	destroy(): void {
		this.canvas.removeEventListener("webglcontextlost", this.onLost);
		this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
		// Browsers allow only a few live contexts, so give this one back straight away.
		this.gl.getExtension("WEBGL_lose_context")?.loseContext();
		this.resources = null;
	}
}
