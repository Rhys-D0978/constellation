// Bundles the plugin into dist/constellation, ready to copy into .obsidian/plugins.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { build } from "esbuild";

const out = "dist/constellation";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
	entryPoints: ["src/obsidian/main.ts"],
	outfile: `${out}/main.js`,
	bundle: true,
	format: "cjs",
	target: "es2022",
	external: ["obsidian"],
	minifySyntax: true,
	logLevel: "info",
});
for (const file of ["manifest.json", "styles.css"]) cpSync(file, `${out}/${file}`);
