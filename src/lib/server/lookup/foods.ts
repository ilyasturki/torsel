import type { Found, Item } from '../../core/lookup.ts';
import type { Locale } from '../../i18n/locale.ts';
import { lookup as words } from '../../i18n/lookup.ts';
import { formatLocale } from '../../i18n/runtime.ts';
import type { Food } from './match.ts';
import { foodByCode, matchFoods } from './match.ts';
import type { Source } from './source.ts';
import { getJson, list, record, spaced, str, urlWith, valuesOf } from './source.ts';

const SEARCH = 'https://search.openfoodfacts.org/search';
const PRODUCT = 'https://world.openfoodfacts.org/api/v2/product/';

const FIELDS = [
	'code',
	'product_name',
	'product_name_fr',
	'product_name_en',
	'brands',
	'nutriments',
	'serving_quantity'
].join(',');

const BARCODE = /^\d{8,14}$/u;

// Pure fat is 900 kcal per 100 g: more is a wrong entry.
const MOST_KCAL = 900;

// A code typed by hand passes through shorter digit strings, which the check digit rules out.
function wholeBarcode(code: string): boolean {
	if (![8, 12, 13, 14].includes(code.length)) return false;
	const sum = [...code]
		.reverse()
		.reduce((total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 1 : 3), 0);
	return sum % 10 === 0;
}

// Open Food Facts caps product reads at 15 a minute for one address.
const productTurn = spaced(4000);

function amount(value: unknown): number | undefined {
	const out = typeof value === 'string' ? Number(value) : value;
	return typeof out === 'number' && Number.isFinite(out) && out >= 0
		? Math.round(out * 10) / 10
		: undefined;
}

function per(kcal: number | undefined): string {
	return kcal === undefined ? '' : words.perHundred(kcal.toLocaleString(formatLocale()));
}

function generic(food: Food): { found: Found; item: Item } {
	const kcal = food.kcal ?? undefined;
	const id = `c${food.code}`;
	return {
		found: { id, title: food.name, subtitle: [per(kcal), 'Ciqual'].filter(Boolean).join(' · ') },
		item: { title: food.name, values: valuesOf({ kcal, protein: food.protein ?? undefined }) }
	};
}

/** A packaged product, or null when it says nothing about its energy. */
function product(value: unknown, language: Locale): { found: Found; item: Item } | null {
	const entry = record(value);
	const code = str(entry.code);
	const title = str(entry[`product_name_${language}`]) || str(entry.product_name);
	const nutriments = record(entry.nutriments);
	const kcal = amount(nutriments['energy-kcal_100g']);
	if (!BARCODE.test(code) || title === '' || kcal === undefined || kcal > MOST_KCAL) return null;
	// The search names brands as a list of tags, the product page as one string.
	const brand = (Array.isArray(entry.brands) ? entry.brands : str(entry.brands).split(','))
		.map((name) => str(name).replace(/^[a-z]{2}:/u, ''))
		.find((name) => name !== '');
	const id = `o${code}`;
	return {
		found: {
			id,
			title,
			subtitle: [brand, per(kcal), 'Open Food Facts'].filter(Boolean).join(' · ')
		},
		item: {
			title,
			values: valuesOf({
				kcal,
				protein: amount(nutriments.proteins_100g),
				serving: amount(entry.serving_quantity) || undefined,
				brand,
				barcode: code
			})
		}
	};
}

async function byBarcode(code: string, language: Locale) {
	await productTurn();
	const url = urlWith(`${PRODUCT}${code}.json`, { fields: FIELDS });
	return product(record(await getJson(url)).product, language);
}

async function packaged(q: string, language: Locale) {
	// Lucene's operators, which a name has no use for.
	const plain = q.replace(/[^\p{L}\p{N}%]+/gu, ' ').trim();
	if (plain === '') return [];
	const search = async (terms: string) => {
		const url = urlWith(SEARCH, { q: terms, langs: language, page_size: '8', fields: FIELDS });
		return list(record(await getJson(url)).hits)
			.map((hit) => product(hit, language))
			.filter((hit) => hit !== null);
	};
	const whole = await search(plain);
	// A wildcard loses the ranking, so it only helps a word still being typed.
	return (whole.length > 0 ? whole : await search(`${plain}*`)).slice(0, 5);
}

export const foods: Source = {
	id: /^(c\d{1,6}|o\d{8,14})$/u,

	async search(q, { language }) {
		let partial = false;
		const barcode = q.replace(/\s+/gu, '');
		const ours = BARCODE.test(barcode) ? [] : matchFoods(q, language).map(generic);
		let theirs: { found: Found; item: Item }[] = [];
		try {
			if (BARCODE.test(barcode)) {
				const one = wholeBarcode(barcode) ? await byBarcode(barcode, language) : null;
				theirs = one === null ? [] : [one];
			} else {
				theirs = await packaged(q, language);
			}
		} catch (error) {
			partial = true;
			console.warn('lookup foods:', error instanceof Error ? error.message : error);
		}
		const all = [...ours, ...theirs];
		return {
			found: all.map(({ found }) => found),
			known: all.map(({ found, item }) => [found.id, item]),
			partial
		};
	},

	async items(ids, language) {
		const out: [string, Item][] = [];
		for (const id of ids) {
			if (id.startsWith('c')) {
				const food = foodByCode(Number(id.slice(1)), language);
				if (food !== undefined) out.push([id, generic(food).item]);
			} else {
				try {
					const one = await byBarcode(id.slice(1), language);
					if (one !== null) out.push([id, one.item]);
				} catch (error) {
					console.warn('lookup foods:', error instanceof Error ? error.message : error);
				}
			}
		}
		return out;
	},

	credits: (ids) => [
		...(ids.some((id) => id.startsWith('c')) ? [words.credits.ciqual] : []),
		...(ids.some((id) => id.startsWith('o')) ? [words.credits.openFoodFacts] : [])
	]
};
