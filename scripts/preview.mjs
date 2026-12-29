// Builds dist/preview.html: one self-contained page running the real engine on a snapshot of a vault.
// Usage: npm run preview -- "C:\path\to\vault"
// The page holds note titles, folders, word counts and links (never note text). Keep it on this computer.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, posix } from "node:path";
import { build } from "esbuild";
import { countWords } from "../src/engine/words.ts";

const vault = process.argv[2];
if (!vault) throw new Error('Say which vault to use: npm run preview -- "C:\\path\\to\\vault"');

const paths = readdirSync(vault, { recursive: true, withFileTypes: true })
	.filter((e) => e.isFile() && e.name.endsWith(".md"))
	.map((e) => join(e.parentPath, e.name).slice(vault.length).replaceAll("\\", "/").replace(/^\//, ""))
	.filter((p) => !p.split("/").some((part) => part.startsWith(".")))
	.sort();

const byName = new Map(paths.map((p) => [basename(p, ".md").toLowerCase(), p]));
const known = new Set(paths);
const resolve = (target, from) => {
	const clean = decodeURIComponent(target).replace(/\.md$/i, "");
	const beside = posix.normalize(posix.join(posix.dirname(from), `${clean}.md`));
	if (known.has(`${clean}.md`)) return `${clean}.md`;
	if (known.has(beside)) return beside;
	return byName.get(clean.split("/").pop().toLowerCase());
};

const notes = [];
const links = [];
for (const path of paths) {
	const text = readFileSync(join(vault, path), "utf8");
	const folders = path.split("/").slice(0, -1);
	notes.push({ id: path, title: basename(path, ".md"), group: folders[0] ?? "", subgroup: folders.slice(1).join("/"), words: countWords(text) });
	const prose = text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
	const targets = new Set();
	for (const m of prose.matchAll(/\[\[([^\]|#^\\]+)/g)) targets.add(m[1].trim());
	for (const m of prose.matchAll(/\]\((?!\w+:)([^)#]+\.md)(?:#[^)]*)?\)/g)) targets.add(m[1]);
	for (const target of targets) {
		const to = resolve(target, path);
		if (to && to !== path) links.push([path, to]);
	}
}

const bundle = await build({
	entryPoints: ["preview/preview.ts"],
	bundle: true,
	write: false,
	format: "iife",
	target: "es2022",
	minify: true,
});
// Keeps note names and code from closing the page's script tags early.
const safeData = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");
const safeScript = (text) => text.replace(/<\/(script)/gi, "<\\/$1");
const html = readFileSync("preview/index.html", "utf8")
	.replace("/*STYLES*/", () => readFileSync("styles.css", "utf8"))
	.replace("/*DATA*/", () => safeData({ name: basename(vault), graph: { notes, links } }))
	.replace("/*SCRIPT*/", () => safeScript(bundle.outputFiles[0].text));
mkdirSync("dist", { recursive: true });
writeFileSync("dist/preview.html", html);
console.log(`dist/preview.html: ${notes.length} notes, ${links.length} links, ${(html.length / 1024).toFixed(0)} KB`);
