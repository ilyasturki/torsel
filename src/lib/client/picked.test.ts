import { describe, expect, it } from 'vitest';

import { createBase, createTable, defaultViews, updateRecord } from '../core/actions.ts';
import { Hlc } from '../core/clock.ts';
import type { LookupSpec } from '../core/lookup.ts';
import type { Change } from '../core/model.ts';
import { Workspace } from '../core/workspace.ts';
import names from '../i18n/names.ts';
import { guessTargets } from '../core/lookup.ts';
import { choiceChanges, pickedValues } from './picked.ts';

function table() {
	const ws = new Workspace();
	const hlc = new Hlc('test');
	const commit = (changes: Change[]): void => {
		for (const change of changes) ws.stamp(change, hlc.tick());
	};
	const base = createBase(ws, 'Carnet');
	commit(base.changes);
	const made = createTable(
		ws,
		base.id,
		'Films',
		[
			{ name: 'Titre', type: 'text' },
			{ name: 'Année de sortie', type: 'number' },
			{ name: 'Réalisation', type: 'text' },
			{ name: 'Genre', type: 'choice', choices: [{ name: 'Drame', color: 'blue' }] },
			{ name: 'Durée', type: 'duration' }
		],
		() => defaultViews(names.fr)
	);
	commit(made.changes);
	const [title, year, director, genre, length] = made.fieldIds;
	return { ws, commit, title, year, director, genre, length };
}

describe('picking a suggestion', () => {
	it('guesses the targets from names and types, one output a field', () => {
		const { ws, title, year, director, genre } = table();
		const fields = ws.fields(ws.field(title)!.table);

		expect(guessTargets('films', fields, title)).toEqual({
			year,
			director,
			genres: genre
		});
	});

	it('writes the name and what it knows, leaving the rest alone', () => {
		const t = table();
		const lookup: LookupSpec = {
			provider: 'films',
			near: null,
			map: { year: t.year, director: t.director, genres: t.genre, minutes: t.length }
		};
		const field = { ...t.ws.field(t.title)!, lookup };
		const picked = pickedValues(t.ws, field, {
			title: 'Le Voyage',
			values: { year: '2001', genres: 'Animation; drame', minutes: '125', director: '' }
		});

		expect(picked.values).toEqual({ [t.title]: 'Le Voyage', [t.year]: 2001, [t.genre]: 'Drame' });
		expect(picked.offers).toEqual({ [t.genre]: ['Animation'] });
	});

	it('keeps the town with the street while no field takes it', () => {
		const t = table();
		const lookup: LookupSpec = { provider: 'address', near: null, map: { postcode: t.director } };
		const field = { ...t.ws.field(t.title)!, lookup };
		const picked = pickedValues(t.ws, field, {
			title: '33 Rue de Châteaudun',
			values: { postcode: '75009', city: 'Paris', full: '33 Rue de Châteaudun, 75009 Paris' }
		});

		expect(picked.values).toEqual({
			[t.title]: '33 Rue de Châteaudun, 75009 Paris',
			[t.director]: '75009'
		});
	});

	it.each([
		['a guessed setting keeps a typed town, and the address says its own', null, 'Lyon'],
		['a chosen setting writes it', 'chosen', 'Paris']
	])('%s', (_, chosen, town) => {
		const t = table();
		t.commit(updateRecord(t.ws, t.title, { name: 'Adresse' }));
		t.commit(updateRecord(t.ws, t.director, { name: 'Ville' }));
		if (chosen !== null) {
			const lookup = { provider: 'address', near: null, map: { city: t.director } };
			t.commit(updateRecord(t.ws, t.title, { lookup }));
		}
		const field = t.ws.field(t.title)!;
		expect(field.lookup?.map).toEqual({ city: t.director });
		const item = {
			title: '33 Rue de Châteaudun',
			values: { city: 'Paris', full: '33 Rue de Châteaudun, 75009 Paris' }
		};
		const picked = pickedValues(t.ws, field, item, { [t.director]: 'Lyon' });

		expect({ [t.director]: 'Lyon', ...picked.values }).toEqual({
			[t.title]: chosen === null ? item.values.full : item.title,
			[t.director]: town
		});
	});

	it.each([
		['5 rue Basse, 75001 Paris', 'Lyon'],
		['5 rue Basse, Paris, France', 'Lyon'],
		['5 rue Basse 75001 Paris', 'Lyon'],
		['7 rue de Paris', 'Paris']
	])('takes the town along only when "%s" held it', (was, town) => {
		const t = table();
		t.commit(updateRecord(t.ws, t.title, { name: 'Adresse' }));
		t.commit(updateRecord(t.ws, t.director, { name: 'Ville' }));
		const field = t.ws.field(t.title)!;
		const item = { title: '1 Rue Neuve', values: { city: 'Lyon' } };
		const picked = pickedValues(t.ws, field, item, { [t.title]: was, [t.director]: 'Paris' });

		expect(picked.values[t.director] ?? 'Paris').toBe(town);
	});

	it('brings no choice of its own: an unknown one is only offered', () => {
		const t = table();
		const lookup: LookupSpec = { provider: 'films', near: null, map: { genres: t.genre } };
		const field = { ...t.ws.field(t.title)!, lookup };
		const picked = pickedValues(t.ws, field, {
			title: 'Totoro',
			values: { genres: 'Surnaturel; surnaturel' }
		});

		expect(picked.values).toEqual({ [t.title]: 'Totoro' });
		expect(picked.offers).toEqual({ [t.genre]: ['Surnaturel'] });
		expect(choiceChanges(t.ws, picked.values)).toEqual([]);
	});

	it('adds the choices the values name and the field lacks', () => {
		const t = table();
		t.commit(choiceChanges(t.ws, { [t.genre]: 'Animation' }));

		expect(t.ws.field(t.genre)!.choices.map((choice) => choice.name)).toEqual([
			'Drame',
			'Animation'
		]);
		expect(choiceChanges(t.ws, { [t.genre]: 'drame' })).toEqual([]);
	});
});
