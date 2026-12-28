import { describe, expect, it } from 'vitest';

import {
	counterField,
	dayField,
	hiddenDay,
	described,
	doneBy,
	lastLike,
	measures,
	mostUsed,
	nextCount,
	steady,
	stepOf,
	suggest,
	titleOf
} from './form.ts';
import type { FieldDef, Rec, Value } from './model.ts';

const field = (id: string, type: string, extra: Partial<FieldDef> = {}): FieldDef =>
	({ id, name: id, type, choices: [], ...extra }) as FieldDef;

const row = (data: Record<string, Value>, id = JSON.stringify(data)): Rec => ({
	id,
	kind: 'row',
	base: 'b_x',
	parent: 't_x',
	data,
	clocks: {}
});

const holding = (...values: number[]): Rec[] => values.map((n) => row({ n }));

describe('step of a number with none set', () => {
	const number = field('n', 'number');

	it('is a tenth on a weight written in decimals', () => {
		expect(stepOf(number, holding(72.4, 72.1, 71.9, 72))).toBe(0.1);
	});

	it('is 2.5 on a bar loaded by plates', () => {
		expect(stepOf(number, holding(40, 42.5, 45, 40, 47.5))).toBe(2.5);
	});

	it('is one on a count and ten on calories', () => {
		expect(stepOf(number, holding(5, 6, 8, 12, 10))).toBe(1);
		expect(stepOf(number, holding(350, 520, 610, 180))).toBe(10);
	});

	it('follows the field when the table holds nothing yet', () => {
		expect(stepOf(number, [])).toBe(1);
		expect(stepOf(field('n', 'number', { decimals: 1 }), [])).toBe(0.1);
		expect(stepOf(field('n', 'number', { step: 0.25 }), holding(1))).toBe(0.25);
	});
});

describe('a number that counts the rows of a day', () => {
	const exercise = field('exercise', 'choice');
	const set = field('set', 'number');
	const reps = field('reps', 'number');
	const day = (of: Rec): string => String(of.data.day);
	const logged = [
		['1', 'squat', 1, 5],
		['1', 'squat', 2, 5],
		['1', 'squat', 3, 4],
		['1', 'press', 1, 8],
		['1', 'press', 2, 8],
		['2', 'squat', 1, 5],
		['2', 'squat', 2, 6]
	].map(([d, e, s, r]) => row({ day: d, exercise: e, set: s, reps: r }));

	it('is found, and reps are not taken for it', () => {
		expect(counterField([reps, set], [exercise], logged, day)).toBe(set);
	});

	it('stays found while the latest day is logged out of order', () => {
		const later = [2, 3].map((s) => row({ day: '2026-02-01', exercise: 'e1', set: s, reps: 9 }));
		expect(counterField([reps, set], [exercise], [...logged, ...later], day)).toBe(set);
	});

	const history = (...days: [number[], number[]][]): Rec[] =>
		days.flatMap(([sets, done], d) =>
			sets.map((s, at) =>
				row({ day: `d${d}`, exercise: 'squat', set: s, reps: done[at] }, `${d}.${at}`)
			)
		);
	const found = (rows: Rec[]) => counterField([reps, set], [exercise], rows, day);

	it('holds when a past day skipped a set', () => {
		expect(
			found(
				history(
					[
						[1, 2, 3, 4],
						[12, 12, 10, 8]
					],
					[
						[2, 3, 4],
						[12, 12, 12]
					]
				)
			)
		).toBe(set);
	});

	it('holds when most days have gaps', () => {
		const gaps: [number[], number[]][] = [
			[
				[2, 3],
				[8, 8]
			],
			[
				[1, 3, 4],
				[8, 8, 6]
			],
			[
				[2, 4],
				[9, 9]
			],
			[
				[1, 2],
				[8, 8]
			]
		];
		expect(found(history(...gaps))).toBe(set);
	});

	it('is not guessed while no past day was counted from 1', () => {
		const firstRemoved: [number[], number[]] = [
			[2, 3, 4],
			[12, 12, 12]
		];
		expect(found(history(firstRemoved))).toBeUndefined();
		expect(found(history(firstRemoved, firstRemoved))).toBeUndefined();
	});

	it('holds when a set or two were removed beside a full day', () => {
		const full: [number[], number[]] = [
			[1, 2, 3, 4],
			[8, 8, 8, 8]
		];
		const without = (...sets: number[]): [number[], number[]] => [sets, sets.map(() => 8)];
		expect(found(history(full, without(2, 3, 4)))).toBe(set);
		expect(found(history(full, without(1, 3, 4), without(1, 2, 4)))).toBe(set);
	});

	it('holds when the second set was logged before the first on some days', () => {
		const inOrder: [number[], number[]] = [
			[1, 2, 3],
			[8, 8, 8]
		];
		const swapped: [number[], number[]] = [
			[2, 1, 3],
			[8, 8, 8]
		];
		expect(found(history(swapped, inOrder, swapped))).toBe(set);
	});

	it.each([
		[5, 3, 1],
		[4, 3, 2],
		[3, 2, 1],
		[1, 3, 5],
		[5, 5, 5],
		[8, 10, 12]
	])('takes reps of %i %i %i for reps, with or without a set column', (...done) => {
		const day: [number[], number[]] = [[1, 2, 3], done];
		const rows = history(day, day, day);
		expect(counterField([reps], [exercise], rows, (of) => String(of.data.day))).toBeUndefined();
		expect(found(rows)).toBe(set);
	});

	it('holds on days all counted from 1', () => {
		expect(
			found(
				history(
					[
						[1, 2, 3],
						[5, 5, 4]
					],
					[
						[1, 2],
						[5, 6]
					]
				)
			)
		).toBe(set);
	});

	it('is not reps or weights that happen to rise', () => {
		const rising = history(
			[
				[8, 10, 12],
				[20, 25, 30]
			],
			[
				[8, 10, 12],
				[20, 25, 30]
			]
		);
		expect(found(rising)).toBeUndefined();
		expect(
			found(
				history([
					[8, 10, 12],
					[5, 5, 5]
				])
			)
		).toBeUndefined();
	});

	it('gives the number after the highest', () => {
		expect(nextCount(set, logged.slice(0, 3))).toBe(4);
		expect(nextCount(set, [])).toBe(1);
	});

	it('is not guessed from a day with one row each', () => {
		expect(counterField([set], [exercise], [logged[0], logged[3]], day)).toBeUndefined();
	});
});

describe('a name typed again', () => {
	const name = field('name', 'text');
	const address = field('address', 'text');
	const price = field('price', 'currency');
	const rating = field('rating', 'rating');
	const fields = [name, address, price, rating];
	const newest = [
		row({ name: 'Café Léon', address: '', price: 30, rating: 7 }),
		row({ name: 'Cafe Leon', address: '3 rue Haute', price: 22, rating: 9 }),
		row({ name: 'Chez Léa', address: '9 quai Bas' })
	];

	it('suggests past values by the start of a word, accents aside, once each', () => {
		expect(suggest(newest, name, 'leo').map((found) => found.value)).toEqual(['Café Léon']);
		expect(suggest(newest, name, 'ch').map((found) => found.value)).toEqual(['Chez Léa']);
		expect(suggest(newest, name, 'c')).toEqual([]);
	});

	it('fills what describes it, never the price or the rating', () => {
		expect(described(fields, newest, name, 'CAFE LEON')).toEqual({ address: '3 rue Haute' });
	});

	it('shows the last row of that name, and none before a name is typed', () => {
		const all = (): boolean => true;
		expect(lastLike(newest, all, [], { field: name, value: 'chez lea' })).toBe(newest[2]);
		expect(lastLike(newest, all, [], { field: name, value: null })).toBeUndefined();
	});
});

describe('what a table measures and how it names a row', () => {
	const note = field('note', 'text');
	const name = field('name', 'text');
	const kg = field('kg', 'number');
	const rpe = field('rpe', 'number');
	const rows = [
		row({ name: 'a', kg: 1, rpe: 8 }),
		row({ name: 'b', kg: 2 }),
		row({ name: 'c', kg: 3 })
	];

	it('leaves out what few rows fill', () => {
		expect(measures([kg, rpe], rows)).toEqual([kg]);
		expect(titleOf([note, name], rows)).toBe(name);
		expect(titleOf([note, name], [])).toBe(note);
	});
});

describe('a row done by what the form measures', () => {
	const kg = field('kg', 'number');
	const side = field('side', 'text');
	const rows = [row({ kg: 1, side: 'l' }), row({ kg: 2 }, 'b'), row({ side: 'r' }, 'c')];

	it('asks for the numbers and nothing else', () => {
		const done = doneBy([kg, side], rows);
		expect(rows.map(done)).toEqual([true, true, false]);
	});
});

describe('the choices offered first', () => {
	const grip = field('grip', 'choices');

	it('puts the most used first, then the newest', () => {
		const rows = [row({ grip: ['b'] }), row({ grip: ['a', 'c'] }), row({ grip: ['c'] }, 'x')];
		expect(mostUsed(rows, grip)).toEqual(['c', 'b', 'a']);
	});
});

describe('the fields nobody changes from set to set', () => {
	const kg = field('kg', 'number');
	const grip = field('grip', 'choice');
	const day = field('day', 'date');
	const dayOf = (rec: Rec): string => String(rec.data.day);
	const session = (date: string, ...sets: [number, string][]): Rec[] =>
		sets.map(([weight, held], at) =>
			row({ day: date, kg: weight, grip: held }, `${date}-${String(at)}`)
		);
	const rows = [
		...session('2026-11-03', [80, 'wide'], [82, 'wide']),
		...session('2026-11-02', [70, 'close'], [75, 'close']),
		...session('2026-11-01', [60, 'wide'], [65, 'wide'])
	];

	it('keeps what varies within a session and folds what does not', () => {
		expect([...steady([kg, grip], rows, [], dayOf)]).toEqual(['grip']);
	});

	it('folds nothing on too few sessions to tell', () => {
		expect([...steady([kg, grip, day], rows.slice(0, 4), [], dayOf)]).toEqual([]);
	});
});

describe('the date that says which day a row is', () => {
	const date = (id: string, name: string, type = 'date'): FieldDef => field(id, type, { name });
	const added = Date.UTC(2026, 11, 22, 12);
	const at = (data: Record<string, Value>): Rec => row({ ...data, _at: added });
	const read = (fields: FieldDef[], rows: Rec[] = [], axes: string[] = []): string | undefined =>
		dayField(fields, rows, axes)?.id;

	it('is the one a chart plots, else the first one', () => {
		const fields = [date('seen', 'Vu le'), date('logged', 'Date')];
		expect(read(fields)).toBe('seen');
		expect(read(fields, [], ['logged'])).toBe('logged');
	});

	it('is never an end, a due date or a birthday, whatever its place', () => {
		for (const name of ['Fin', 'Échéance', 'Date limite', 'End date', 'Due', 'Birthday']) {
			expect(read([date('a', name), date('b', 'Jour')], [], ['a']), name).toBe('b');
			expect(read([date('a', name)]), name).toBeUndefined();
		}
		expect(read([date('a', 'Début'), date('b', 'Fin')])).toBe('a');
	});

	it('is not one whose values lie ahead of the day rows are added, or far behind it', () => {
		const fields = [date('a', 'Pour le'), date('b', 'Date')];
		expect(read(fields, [at({ a: '2027-01-05' }), at({ a: '2027-02-01' })])).toBe('b');
		expect(read(fields, [at({ a: '1990-04-02' }), at({ a: '1985-11-30' })])).toBe('b');
		// An imported history is behind, and one planned row does not count.
		expect(read(fields, [at({ a: '2024-03-01' }), at({ a: '2027-01-05' }), at({ a: '' })])).toBe(
			'a'
		);
		expect(read(fields, [at({ a: '2026-12-22' }), at({})])).toBe('a');
	});

	it('is a datetime as well, and never a computed one', () => {
		const computed = field('f', 'formula', { name: 'Date', result: 'date' });
		expect(read([computed, date('t', 'Heure', 'datetime')], [], ['f'])).toBe('t');
		expect(read([computed])).toBeUndefined();
	});

	it('is filled where the form hides it, unless a source or a suggestion does', () => {
		const day = date('d', 'Date');
		const now = new Date(2026, 11, 22, 0, 5);
		const none = new Set<string>();
		expect(hiddenDay(day, {}, [], none, now)).toEqual({ d: '2026-12-22' });
		expect(hiddenDay(date('d', 'Date', 'datetime'), {}, [], none, now)).toEqual({
			d: '2026-12-22T00:05'
		});
		expect(hiddenDay(day, { d: '2026-12-01' }, [], none, now)).toEqual({});
		expect(hiddenDay(day, {}, [day], none, now)).toEqual({});
		expect(hiddenDay(day, {}, [], new Set(['d']), now)).toEqual({});
		expect(hiddenDay(undefined, {}, [], none, now)).toEqual({});
	});
});
