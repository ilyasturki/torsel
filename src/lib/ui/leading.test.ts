import { describe, expect, it } from 'vitest';

import { leading } from './leading.ts';

const choices = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => ({ name, color: null }));
const names = (used: string[], picked: string[]): string[] =>
	leading(choices, used, picked).map((choice) => choice.name);

describe('the leading choices', () => {
	it('shows five, the used ones first', () => {
		expect(names(['f', 'c'], [])).toEqual(['f', 'c', 'a', 'b', 'd']);
	});

	it('adds a picked one outside them last, so no chip moves', () => {
		expect(names(['f', 'c'], ['g'])).toEqual(['f', 'c', 'a', 'b', 'd', 'g']);
		expect(names(['f', 'c'], ['c'])).toEqual(['f', 'c', 'a', 'b', 'd']);
	});
});
