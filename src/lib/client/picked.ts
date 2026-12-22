import { updateRecord } from '../core/actions.ts';
import { fillValue } from '../core/autofill.ts';
import { fold } from '../core/form.ts';
import { LOOKUP_OUTPUTS, outputFits } from '../core/lookup.ts';
import type { Item, LookupProvider } from '../core/lookup.ts';
import type { Change, FieldDef, Value } from '../core/model.ts';
import { hasChoices } from '../core/model.ts';
import type { Workspace } from '../core/workspace.ts';
import { nextChoice } from '../ui/colors.ts';
import called from './lookup-fields.json' with { type: 'json' };

export type Picked = {
	values: Record<string, Value>;
	/** Field id → names it has no choice for: offered to the person, never added by the pick. */
	offers: Record<string, string[]>;
};

/** What a picked suggestion writes: the name into its field, each mapped value it knows into its own. */
export function pickedValues(ws: Workspace, field: FieldDef, item: Item): Picked {
	const values: Record<string, Value> = { [field.id]: item.title };
	const offers: Record<string, string[]> = {};
	const spec = field.lookup;
	if (spec === null) return { values, offers };

	for (const [output, id] of Object.entries(spec.map)) {
		const raw = item.values[output]?.trim();
		const target = ws.field(id);
		if (!raw || target === undefined || target.id === field.id || target.table !== field.table) {
			continue;
		}
		if (!outputFits(spec.provider, output, target.type)) continue;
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

/** Output → the field its name and type point at; a field takes one output at most. */
export function guessTargets(
	provider: LookupProvider,
	fields: readonly FieldDef[],
	self: string
): Record<string, string> {
	const map: Record<string, string> = {};
	const taken = new Set([self]);
	const outputs = Object.keys(LOOKUP_OUTPUTS[provider]) as (keyof typeof called)[];
	for (const exact of [true, false]) {
		for (const output of outputs) {
			if (output in map) continue;
			const found = fields.find((field) => {
				if (taken.has(field.id) || !outputFits(provider, output, field.type)) return false;
				const name = fold(field.name);
				const words = name.split(/[^\p{L}\d]+/u);
				return called[output].some((word) => (exact ? name === word : words.includes(word)));
			});
			if (found !== undefined) {
				map[output] = found.id;
				taken.add(found.id);
			}
		}
	}
	return map;
}
