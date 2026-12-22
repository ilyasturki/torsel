import { describe, expect, it } from 'vitest';

import { matchFoods } from './match.ts';

const first = (q: string, language: 'fr' | 'en' = 'fr') => matchFoods(q, language)[0]?.name;

describe('food search', () => {
	it.each([
		['banane', 'Banane, chair sans peau, crue'],
		['bananes', 'Banane, chair sans peau, crue'],
		['ban', 'Banane, chair sans peau, crue'],
		['riz cuit', 'Riz blanc, cuit, sans sel ajouté'],
		['œuf', 'Oeuf cru'],
		['Oeufs', 'Oeuf cru'],
		['lentilles cuites', "Lentille, bouillie/cuite à l'eau (aliment moyen)"],
		['blanc de poulet', 'Poulet, filet sans peau cru'],
		['pain au chocolat', 'Pain au chocolat, artisanal'],
		['lait', 'Lait entier (aliment moyen)']
	])('ranks the plain food first for %s', (q, name) => {
		expect(first(q)).toBe(name);
	});

	it('reads the English names', () => {
		expect(first('cooked rice', 'en')).toBe('Rice, white, cooked, no added salt');
		expect(first('eggs', 'en')).toBe('Egg, raw');
	});

	it('has nothing for what the table lacks', () => {
		expect(matchFoods('skyr', 'fr')).toEqual([]);
	});
});
