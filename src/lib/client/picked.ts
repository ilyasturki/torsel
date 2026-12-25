import { updateRecord } from '../core/actions.ts';
import { sameValue } from '../core/entry.ts';
import { fillValue } from '../core/autofill.ts';
import { bare, isConnector, outputFits } from '../core/lookup.ts';
import type { Item } from '../core/lookup.ts';
import type { Change, FieldDef, Value } from '../core/model.ts';
import { hasChoices } from '../core/model.ts';
import type { Workspace } from '../core/workspace.ts';
import { nextChoice } from '../ui/colors.ts';

export type Picked = {
	values: Record<string, Value>;
	/** Field id → names it has no choice for: offered to the person, never added by the pick. */
	offers: Record<string, string[]>;
};

const filled = (value: Value | undefined): value is Value =>
	value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && !value.length);

/** Whether an address says it: a town after a comma or a postcode, so « rue de Paris » names none. */
function says(address: Value | undefined, output: 'city' | 'postcode', part: Value | undefined) {
	if (!filled(address) || !filled(part)) return false;
	const word = bare(String(part)).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
	const around =
		output === 'city'
			? `(?:,|\\d{4,6})\\s*${word}(?=\\s*(?:,|$))`
			: `(?<![^\\s,])${word}(?![^\\s,])`;
	return new RegExp(around, 'u').test(bare(String(address)));
}

export function unwritten(
	held: Record<string, Value>,
	wrote: Record<string, Value> = {}
): Record<string, Value> {
	return Object.fromEntries(
		Object.entries(held).filter(([id, value]) => !(id in wrote) || !sameValue(value, wrote[id]))
	);
}

// `held` is the row as it was, with the field's old address rather than what was typed to search.
export function pickedValues(
	ws: Workspace,
	field: FieldDef,
	item: Item,
	held: Record<string, Value> = {}
): Picked {
	const values: Record<string, Value> = { [field.id]: item.title };
	const offers: Record<string, string[]> = {};
	const spec = field.lookup;
	if (spec === null) return { values, offers };
	// A setting nobody chose never replaces what a cell already says.
	const guessed = ws.live(field.id)?.data.lookup == null;
	// A town the old address said belongs to it, and leaves with it.
	const stale = (['city', 'postcode'] as const).some((part) =>
		says(held[field.id], part, held[spec.map[part]])
	);
	const kept = (output: string): boolean => {
		if (stale && spec.provider === 'address' && (output === 'city' || output === 'postcode')) {
			return false;
		}
		const value = held[spec.map[output]];
		return guessed && filled(value) && bare(String(value)) !== bare(item.values[output] ?? '');
	};
	const townless =
		spec.map.city === undefined ||
		ws.field(spec.map.city) === undefined ||
		(spec.provider === 'address' && (kept('city') || kept('postcode')));
	// With no field for its town, an address carries it itself.
	if (spec.provider === 'address' && townless) {
		values[field.id] = item.values.full ?? item.title;
	}

	for (const [output, id] of Object.entries(spec.map)) {
		// With no field for its town, a venue's address carries it itself.
		const whole = output === 'address' && townless;
		const raw = (whole ? (item.values.full ?? item.values.address) : item.values[output])?.trim();
		const target = ws.field(id);
		if (!raw || target === undefined || target.id === field.id || target.table !== field.table) {
			continue;
		}
		if (kept(output)) continue;
		// A connected service's own types live on the server: what fits the field is what gets in.
		if (!isConnector(spec.provider) && !outputFits(spec.provider, output, target.type)) continue;
		if (!hasChoices(target.type)) {
			const value = fillValue(target, raw);
			if (value !== undefined) values[target.id] = value;
			continue;
		}
		const known: string[] = [];
		const fresh: string[] = [];
		for (const name of raw.split(';').map((part) => part.trim())) {
			if (name === '') continue;
			const choice = target.choices.find(
				(one) => one.name.toLowerCase() === name.toLowerCase()
			)?.name;
			const list = choice === undefined ? fresh : known;
			const spelled = choice ?? name;
			if (!list.some((one) => one.toLowerCase() === spelled.toLowerCase())) list.push(spelled);
		}
		if (fresh.length > 0) offers[target.id] = fresh;
		if (known.length > 0) values[target.id] = target.type === 'choice' ? known[0] : known;
	}
	return { values, offers };
}

function withNames(field: FieldDef, names: string[]): FieldDef['choices'] {
	return names.reduce((choices, raw) => {
		const name = raw.trim();
		const known = choices.some((choice) => choice.name.toLowerCase() === name.toLowerCase());
		return name === '' || known ? choices : [...choices, nextChoice(choices, name)];
	}, field.choices);
}

/** The choices these values name and their fields lack, added by the same step that writes them. */
export function choiceChanges(ws: Workspace, values: Record<string, Value>): Change[] {
	return Object.entries(values).flatMap(([id, value]) => {
		const field = ws.field(id);
		if (field === undefined || !hasChoices(field.type)) return [];
		const names = (Array.isArray(value) ? value : [value]).filter(
			(name): name is string => typeof name === 'string'
		);
		const choices = withNames(field, names);
		if (choices.length === field.choices.length) return [];
		return updateRecord(ws, id, {
			choices: choices.map((choice) => ({ name: choice.name, color: choice.color }))
		});
	});
}
