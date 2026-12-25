import type { Words } from './words.ts';

export function spending(t: Words): { id: string; name: string; value: number }[] {
	return [
		{ id: 'groceries', name: t.groceries, value: 42.1 },
		{ id: 'train', name: t.train, value: 18 },
		{ id: 'coffee', name: t.coffee, value: 3.2 },
		{ id: 'cinema', name: t.cinema, value: 11.5 },
		{ id: 'pharmacy', name: t.pharmacy, value: 8.75 },
		{ id: 'gift', name: t.gift, value: 25 }
	];
}
