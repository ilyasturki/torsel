import { afterEach, describe, expect, it } from 'vitest';

import { assistant } from '../i18n/assistant.ts';
import { readServerLocale } from '../i18n/runtime.ts';
import { sources } from '../i18n/sources.ts';
import { inLocale } from './summaries.ts';

afterEach(() => readServerLocale(() => undefined));

describe('inLocale', () => {
	it('words a summary stored in one language in the other, names as they are', () => {
		const written = (): string[] => [
			assistant.addRows(1, 'Films'),
			assistant.addRows(7, 'Films'),
			assistant.changeRows(2, 'Films'),
			assistant.deleteRows(1, 'Mangas'),
			assistant.importRows(12, 'Films'),
			assistant.newTable('Restos Paris 9e'),
			assistant.newTableFrom('Films', 'films.csv'),
			assistant.newBase('Perso'),
			assistant.newField('Vu le', 'Films'),
			assistant.changeField('Name', 'Films'),
			assistant.newView('Poids', 'Balance'),
			assistant.renameTable('Table 2', 'Films'),
			assistant.deleteField('Lien'),
			assistant.moveField('Note', 'Films'),
			assistant.restore('backup.json'),
			sources.connected('Films', 'Letterboxd')
		];
		readServerLocale(() => 'en');
		const english = written();
		readServerLocale(() => 'fr');
		const french = written();
		expect(english.map(inLocale)).toEqual(french);
		readServerLocale(() => 'en');
		expect(french.map(inLocale)).toEqual(english);
		expect(english.map(inLocale)).toEqual(english);
	});

	it('words a default view name too, and leaves what it does not know', () => {
		readServerLocale(() => 'fr');
		expect(inLocale('Change view "Entry" on Restos')).toBe(
			assistant.changeView('Formulaire', 'Restos')
		);
		// Written before the screens lost the word.
		expect(inLocale('New view "Volume" on Films')).toBe(assistant.newView('Volume', 'Films'));
		expect(inLocale('Vue «\u00a0Volume\u00a0» déplacée sur Films')).toBe(
			assistant.moveView('Volume', 'Films')
		);
		expect(inLocale('Something else')).toBe('Something else');
	});
});
