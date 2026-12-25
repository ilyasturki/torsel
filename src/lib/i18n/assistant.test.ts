import { describe, expect, it } from 'vitest';

import { whereNow } from './assistant.ts';

describe('a stored context line', () => {
	it.each([
		['Sur Courses, Grille', 'On Courses, Rows'],
		['Sur Courses, Mes repas, 2 lignes sélectionnées', 'On Courses, Mes repas, 2 rows selected'],
		['Sur Courses, 1 ligne sélectionnée', 'On Courses, 1 row selected'],
		['Toutes les tables', 'All tables'],
		['Réglages', 'Settings'],
		['something else', 'something else']
	])('reads %s as %s in English', (stored, shown) => {
		expect(whereNow(stored)).toBe(shown);
	});
});
