import { describe, expect, it } from 'vitest';

import { addField, createBase, createTable, insertRows, moveTable } from './actions.ts';
import { Hlc } from './clock.ts';
import type { Change } from './model.ts';
import { computeRecords, createNamedViews } from './sql.ts';
import type { Engine } from './sql.ts';
import { Workspace } from './workspace.ts';

function account() {
	const ws = new Workspace();
	const hlc = new Hlc('test');
	const apply = ({ changes }: { changes: Change[] }): void => {
		for (const change of changes) ws.stamp(change, hlc.tick());
	};
	const space = (name: string): string => {
		const made = createBase(ws, name);
		apply(made);
		return made.id;
	};
	const table = (base: string, name: string, more: Parameters<typeof createTable>[3] = []) => {
		const made = createTable(ws, base, name, [{ name: 'Name', type: 'text' }, ...more], () => []);
		apply(made);
		apply(insertRows(ws, made.id, [{ [made.fieldIds[0]]: name }]));
		return made;
	};
	const rowsSent = (
		base: string,
		also: string[] = [],
		unsaved?: { table: string; stored: string }
	) =>
		computeRecords(ws, base, also, unsaved)
			.filter((rec) => rec.kind === 'row')
			.map((rec) => ws.get(rec.parent)?.data.name)
			.sort();
	return { ws, apply, space, table, rowsSent };
}

describe('what the SQL worker is sent', () => {
	it("is one space's rows, and no other's, when nothing crosses a space", () => {
		const { space, table, rowsSent } = account();
		const home = space('Home');
		const away = space('Away');
		table(home, 'Notes');
		table(away, 'Films');

		expect(rowsSent(home)).toEqual(['Notes']);
	});

	it('adds the tables reached through links and formulas, step by step', () => {
		const { ws, apply, space, table, rowsSent } = account();
		const home = space('Home');
		const away = space('Away');
		const shops = table(away, 'Shops');
		const goods = table(away, 'Goods', [{ name: 'Shop', type: 'link', target: shops.id }]);
		const trips = table(home, 'Trips', [{ name: 'Good', type: 'link', target: goods.id }]);
		const costs = table(away, 'Costs', [{ name: 'Trip', type: 'link', target: trips.id }]);
		table(away, 'Films');

		expect(rowsSent(home)).toEqual(['Goods', 'Shops', 'Trips']);

		apply(
			addField(ws, trips.id, {
				name: 'Spent',
				type: 'formula',
				expr: `COUNT({{${costs.id}}})`
			})
		);
		expect(rowsSent(home)).toEqual(['Costs', 'Goods', 'Shops', 'Trips']);
	});

	it('adds what a formula not yet saved would read, and follows a moved table', () => {
		const { ws, apply, space, table, rowsSent } = account();
		const home = space('Home');
		const away = space('Away');
		const trips = table(home, 'Trips');
		const costs = table(away, 'Costs', [{ name: 'Trip', type: 'link', target: trips.id }]);

		expect(rowsSent(home)).toEqual(['Trips']);
		expect(rowsSent(home, [], { table: trips.id, stored: `COUNT({{${costs.id}}})` })).toEqual([
			'Costs',
			'Trips'
		]);

		apply(moveTable(ws, costs.id, home));
		expect(rowsSent(home)).toEqual(['Costs', 'Trips']);
		expect(rowsSent(away)).toEqual([]);
	});

	it('writes no pushed id into the SQL of a link', () => {
		const { ws, space, table } = account();
		const home = space('Home');
		const id = 'x; drop table records';
		ws.replace({ ...ws.get(table(home, 'Shops').id)!, id });
		table(home, 'Trips', [{ name: 'Shop', type: 'link', target: id }]);

		const run: string[] = [];
		createNamedViews({ exec: (sql: string) => run.push(sql) } as unknown as Engine, ws, home);

		expect(run.join('\n')).toContain('create view "Trips"');
		expect(run.join('\n')).not.toContain(id);
	});
});
