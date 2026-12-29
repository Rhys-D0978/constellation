import { TUNING } from "./tuning.ts";

const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;
/** Chinese, Japanese and Thai are written without spaces, so each character counts. Everything else counts by word. */
const WORD =
	/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])[\p{L}\p{N}\p{M}])+(?:['’\-_.](?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])[\p{L}\p{N}\p{M}])+)*/gu;

export function countWords(markdown: string): number {
	const body = markdown.replace(FRONTMATTER, "");
	let count = 0;
	WORD.lastIndex = 0;
	while (WORD.exec(body)) count++;
	return count;
}

/**
 * 0 to 1. Follows a square root, then flattens as it nears 1.
 * It depends only on the note itself, never on the rest of the vault, so growth over months stays visible.
 */
export function sizeOf(words: number): number {
	const t = Math.sqrt(Math.max(0, words) / TUNING.size.softCap);
	return t / Math.cbrt(1 + t * t * t);
}

export function radiusOf(words: number): number {
	return TUNING.size.min + (TUNING.size.max - TUNING.size.min) * sizeOf(words);
}
