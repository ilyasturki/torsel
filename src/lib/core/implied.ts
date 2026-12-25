import { bare, guessTargets, lookupOf } from './lookup.ts';
import type { LookupSpec } from './lookup.ts';
import type { Rec } from './model.ts';
import { isDeleted } from './model.ts';
import { fieldDef } from './workspace.ts';
import type { Workspace } from './workspace.ts';
import called from './lookup-fields.json' with { type: 'json' };

/** The address suggestions a text field has without anyone setting them: by its name or its values. */

const NAMED = new Set(['adresse', 'adresses', 'address', 'addresses', 'rue', 'street']);
// "Adresse mail", "IP address": addresses no map knows.
const ELSEWHERE = new Set([
	'mail',
	'email',
	'courriel',
	'ip',
	'mac',
	'web',
	'url',
	'site',
	'wallet'
]);

const STREETS = [
	/^\d{1,4}\s*(?:bis|ter|quater)?\s*,?\s+(?:rue|avenue|av\.?|boulevard|bd\.?|place|chemin|impasse|allée|allee|route|cours|quai|square|passage|faubourg)\s/iu,
	/^\d{1,5}[a-z]?\s+(?:[\p{L}'.-]+\s+){1,4}(?:street|st|road|rd|avenue|ave|lane|drive|boulevard|blvd|square|way)\b/iu
];
// What names the kind of a field rather than which address it belongs to.
const KIND = new Set([
	...[...called.address, ...called.city, ...called.postcode].flatMap((each) => each.split(' ')),
	'de',
	'd',
	'du',
	'la',
	'le',
	'l',
	'of',
	'the',
	's',
	''
]);

/** "Ville d'arrivée" and "Adresse d'arrivée" are both "arrivee". */
function qualifier(rec: Rec): string {
	return bare(String(rec.data.name ?? ''))
		.split(/[^\p{L}\d]+/u)
		.filter((word) => !KIND.has(word))
		.join(' ');
}

// Fewer filled cells say nothing yet; past the last of them, older habits don't count.
const ENOUGH = 3;
const READ = 50;
const SHARE = 0.6;

function namedAsOne(name: string): boolean {
	const words = name
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.split(/[^\p{L}]+/u);
	return words.some((word) => NAMED.has(word)) && !words.some((word) => ELSEWHERE.has(word));
}

function liveOf(ws: Workspace, table: string, kind: 'field' | 'row'): Rec[] {
	return ws.everChildren(table, kind).filter((rec) => !isDeleted(rec));
}

function holdsStreets(ws: Workspace, field: Rec): boolean {
	const filled = liveOf(ws, field.parent, 'row')
		.flatMap((row) => {
			const value = row.data[field.id];
			return typeof value === 'string' && value.trim() !== '' ? [value.trim()] : [];
		})
		.slice(-READ);
	const streets = filled.filter((value) => STREETS.some((street) => street.test(value)));
	return filled.length >= ENOUGH && streets.length >= filled.length * SHARE;
}

type Around = { near: string | null; nearName?: string };

function aroundIn(fields: Iterable<Rec>): Around | null {
	for (const rec of fields) {
		if (rec.kind !== 'field' || isDeleted(rec)) continue;
		const spec = lookupOf(rec.data.lookup);
		if (spec?.near) {
			return {
				near: spec.near,
				...(spec.nearName === undefined ? {} : { nearName: spec.nearName })
			};
		}
	}
	return null;
}

/** Where a table's places are, else the account's: what a new address field starts from. */
export function nearby(ws: Workspace, table: string): Around {
	return aroundIn(liveOf(ws, table, 'field')) ?? aroundIn(ws.records.values()) ?? { near: null };
}

const memo = new WeakMap<Workspace, Map<string, { key: string; spec: LookupSpec | null }>>();

export function impliedLookup(ws: Workspace, field: Rec): LookupSpec | null {
	// Anything stored, turned off included, is the person's word.
	if (field.data.lookup !== undefined && field.data.lookup !== null) return null;
	let held = memo.get(ws);
	if (held === undefined) memo.set(ws, (held = new Map()));
	const key = `${ws.revision(field.parent)}.${ws.fieldsRevision()}`;
	const known = held.get(field.id);
	if (known?.key === key) return known.spec && { ...known.spec };
	const spec = implied(ws, field);
	held.set(field.id, { key, spec });
	return spec && { ...spec };
}

function isAddress(ws: Workspace, field: Rec, siblings: Rec[]): boolean {
	return (
		namedAsOne(String(field.data.name ?? '')) ||
		siblings.some((other) => lookupOf(other.data.lookup)?.map.address === field.id) ||
		holdsStreets(ws, field)
	);
}

/** With several addresses, only a town or postcode named after this one is surely its own. */
function besides(ws: Workspace, field: Rec, siblings: Rec[]): Rec[] {
	const others = siblings.filter(
		(other) => other.id !== field.id && other.data.type === 'text' && isAddress(ws, other, siblings)
	);
	if (others.length === 0) return siblings;
	const mine = qualifier(field);
	if (others.some((other) => qualifier(other) === mine)) return [];
	return siblings.filter((one) => qualifier(one) === mine);
}

/** Where a picked address goes: fields named after this one first, never ones named after another. */
export function addressTargets(
	ws: Workspace,
	field: Rec,
	locked: ReadonlySet<string> = new Set()
): Record<string, string> {
	const siblings = liveOf(ws, field.parent, 'field');
	const mine = qualifier(field);
	const anothers = (one: Rec): boolean => {
		const theirs = qualifier(one);
		return (
			mine !== '' &&
			theirs !== '' &&
			theirs !== mine &&
			siblings.some(
				(named) =>
					named.id !== one.id && named.data.type === 'text' && qualifier(named) === theirs
			)
		);
	};
	const pool = besides(ws, field, siblings).filter((one) => !locked.has(one.id) && !anothers(one));
	const own = mine === '' ? [] : pool.filter((one) => qualifier(one) === mine);
	const guess = (fields: Rec[]) => guessTargets('address', fields.map(fieldDef), field.id);
	return { ...guess(pool), ...guess(own) };
}

function implied(ws: Workspace, field: Rec): LookupSpec | null {
	const siblings = liveOf(ws, field.parent, 'field');
	if (!isAddress(ws, field, siblings)) return null;
	return {
		provider: 'address',
		...nearby(ws, field.parent),
		map: addressTargets(ws, field)
	};
}
