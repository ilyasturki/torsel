import assistantWords, { assistant, formerSummaries } from '../i18n/assistant.ts';
import { defaultViewName } from '../i18n/names.ts';
import sourceWords, { sources } from '../i18n/sources.ts';

type Words = (...args: never[]) => string;

// Which arguments of a summary are a view's name, which may be a default one.
const VIEW_ARGS: Partial<Record<string, number[]>> = {
	newView: [0],
	changeView: [0],
	deleteView: [0],
	moveView: [0],
	renameView: [0, 1]
};

// Longest templates first: "New table "x" from y" is also a "New table".
const COUNTED = ['addRows', 'changeRows', 'deleteRows', 'importRows'] as const;
const NAMED = [
	'newTableFrom',
	'newTable',
	'newBase',
	'newField',
	'changeField',
	'newView',
	'changeView',
	'deleteBase',
	'deleteTable',
	'deleteField',
	'deleteView',
	'renameBase',
	'renameTable',
	'renameView',
	'moveTable',
	'moveTablePlace',
	'moveBase',
	'moveField',
	'moveView',
	'connected',
	'newConnection',
	'dropConnection',
	'reach',
	'changeLink',
	'stopSource',
	'restore'
] as const;

const SLOTS = ['\u0001a', '\u0001b'];

type Template = { key: string; pattern: RegExp; count: boolean };

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

function patternOf(sample: string, count: number | null): RegExp {
	let source = escaped(sample);
	if (count !== null) source = source.replace(String(count), '(?<count>\\d+)');
	for (const [index, slot] of SLOTS.entries()) {
		source = source.replace(slot, `(?<a${index}>.*?)`);
	}
	return new RegExp(`^${source}$`, 'u');
}

function templatesOf(words: Record<string, unknown>): Template[] {
	const made: Template[] = [];
	for (const key of COUNTED) {
		const fn = words[key] as ((count: number, table: string) => string) | undefined;
		if (fn === undefined) continue;
		made.push({ key, pattern: patternOf(fn(1, SLOTS[0]), 1), count: true });
		made.push({ key, pattern: patternOf(fn(2, SLOTS[0]), 2), count: true });
	}
	for (const key of NAMED) {
		const fn = words[key] as ((a: string, b: string) => string) | undefined;
		if (fn !== undefined) {
			made.push({ key, pattern: patternOf(fn(SLOTS[0], SLOTS[1]), null), count: false });
		}
	}
	return made;
}

let templates: Template[] | null = null;

/** A change's stored summary, written in whatever language that day, in the current one. */
export function inLocale(summary: string): string {
	templates ??= [assistantWords, formerSummaries, sourceWords].flatMap((catalog) =>
		Object.values(catalog).flatMap((words) => templatesOf(words))
	);
	for (const { key, pattern, count } of templates) {
		const found = pattern.exec(summary)?.groups;
		if (found === undefined) continue;
		const args = Object.keys(found)
			.filter((name) => name !== 'count')
			.toSorted()
			.map((name, index) =>
				VIEW_ARGS[key]?.includes(index) ? defaultViewName(found[name]) : found[name]
			);
		const table = (key === 'connected' ? sources : assistant) as unknown as Record<string, Words>;
		const fn = table[key] as (...values: unknown[]) => string;
		return count ? fn(Number(found.count), ...args) : fn(...args);
	}
	return summary;
}
