import { describe, expect, it } from 'vitest';

import names from '#lib/i18n/names.ts';

import { fieldSpecs, guessColumns } from './csv.ts';
import { matchChoice, matchName, nameTaken, numberedName } from './names.ts';

describe('names', () => {
	it('finds a name taken whatever its case and spaces, leaving out the one renamed', () => {
		const tables = [
			{ id: 't1', name: 'Sets' },
			{ id: 't2', name: 'Runs' }
		];

		expect(nameTaken(tables, ' sets ')).toEqual({ id: 't1', name: 'Sets' });
		expect(nameTaken(tables, 'Sets', 't1')).toBeUndefined();
		expect(nameTaken(tables, 'Lifts')).toBeUndefined();
	});

	it('matches across accents, but not other scripts’ marks or several accented names', () => {
		expect(matchName(['Épaules'], 'epaules')).toBe('Épaules');
		expect(matchName(['はは'], 'ばば')).toBeUndefined();
		expect(matchName(['की'], 'का')).toBeUndefined();
		expect(matchName(['Côte', 'Côté'], 'cote')).toBeUndefined();
		expect(matchName(['Côte', 'Côté'], 'côté')).toBe('Côté');
	});

	it('matches a choice across hyphens and spacing, never joining digits', () => {
		expect(matchChoice(['Petit-déjeuner'], 'petit dejeuner')).toBe('Petit-déjeuner');
		expect(matchChoice(['5-10'], '510')).toBeUndefined();
		expect(matchChoice(['5-10'], '5 10')).toBe('5-10');
		expect(matchChoice(['Sous-sol', 'Sous sol'], 'soussol')).toBeUndefined();
	});

	it('numbers a name already taken', () => {
		expect(numberedName(['Sets'], 'Lifts')).toBe('Lifts');
		expect(numberedName(['Sets', 'sets (2)'], ' Sets ')).toBe('Sets (3)');
	});

	it('numbers a header the file repeats, and one the table already has', () => {
		const columns = guessColumns(
			[
				['Weight', 'weight', 'Reps'],
				['80', '82', '8']
			],
			names.en
		);

		expect(fieldSpecs(columns).map((spec) => spec.name)).toEqual(['Weight', 'weight (2)', 'Reps']);
		expect(fieldSpecs(columns, ['Reps']).map((spec) => spec.name)).toEqual([
			'Weight',
			'weight (2)',
			'Reps (2)'
		]);
	});
});
