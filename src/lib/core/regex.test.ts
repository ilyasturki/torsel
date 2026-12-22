import { afterEach, describe, expect, it } from 'vitest';

import { Interrupted, PATTERN, watch } from './patience.ts';
import { Pattern } from './regex.ts';

afterEach(() => watch(() => false));

function ours(source: string, text: string): (string | undefined)[] | null {
	return new Pattern(source).exec(text);
}

function native(source: string, text: string): (string | undefined)[] | null {
	const match = new RegExp(source, 'u').exec(text);
	return match === null ? null : [...match];
}

const CASES: [string, string[]][] = [
	['\\d{4}-\\d{2}', ['le 2026-12-22', 'rien', '20-1']],
	['(\\p{L}+)\\s(\\p{L}+)', ['Développé couché', '1 2']],
	['^(a+)+$', ['aaaa', 'aaab']],
	['(a|ab)(c|bcd)(d*)', ['abcd']],
	['(z)((a+)?(b+)?(c))*', ['zaacbbbcac']],
	['(?:a*?)*b', ['aab', 'c']],
	['(a*)*', ['b', 'aab']],
	['(?=(a+))a*b\\1', ['baaabac']],
	['(.*?)a(?!(a+)b\\2c)\\2(.*)', ['baaabaac']],
	['(?<=(\\d+)(\\d+))$', ['1053']],
	['(?<=\\1(.))x', ['aax', 'abx']],
	['(?<!€)\\b\\d+', ['€12 34', '€5']],
	['(?<year>\\d{4}).*\\k<year>', ['2024 et 2024', '2024 et 2025']],
	['[^\\]a-c-]+', ['ab]xyz-', '-']],
	['\\u{1F600}|\\uD83D\\uDE01', ['ok 😁', '😀']],
	['.', ['\n😀', '\n']],
	['\\Bb', ['ab b', 'b']],
	['x{2,3}?', ['xxxx', 'x']],
	['(x){0}y', ['y']],
	['(?:|a)+$', ['aa', '']],
	['[\\s\\S]*?end', ['a\nend end']],
	['\\cJ\\x41\\/\\.\\-?'.replace('\\-', '\\/'), ['\nA/.', '\nA/./']],
	['()|a', ['a']],
	['((a)|b)*', ['ab', 'ba']]
];

describe('a pattern run one step at a time', () => {
	it.each(CASES)('reads %s as the native engine does', (source, texts) => {
		for (const text of texts) expect(ours(source, text)).toEqual(native(source, text));
	});

	it('agrees with the native engine on patterns made at random', () => {
		let seed = 7;
		const pick = <T>(list: T[]): T => {
			seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
			return list[Math.floor((seed / 2_147_483_648) * list.length)];
		};
		const atom = (depth: number): string => {
			const leaf = ['a', 'b', '.', '[ab]', '[^a]', '\\w', '^', '$', '\\b', '\\B'];
			if (depth === 0) return pick(leaf);
			const inner = (): string => many(depth - 1);
			return pick([
				() => pick(leaf),
				() => `(${inner()})`,
				() => `(?:${inner()}|${inner()})`,
				() => `(?=${inner()})`,
				() => `(?!${inner()})`,
				() => `(?<=${inner()})`,
				() => `(${inner()})\\1`
			])();
		};
		const many = (depth: number): string =>
			Array.from({ length: pick([1, 2, 3]) }, () => {
				const one = atom(depth);
				const fixed = /^(?:[\^$]|\\[bB]|\(\?(?:[=!]|<=))/u.test(one);
				return fixed ? one : one + pick(['', '', '*', '+', '?', '*?', '{1,2}', '{2}', '+?']);
			}).join('');

		for (let i = 0; i < 4_000; i += 1) {
			const source = many(2);
			const text = Array.from({ length: pick([0, 1, 3, 5, 7]) }, () => pick(['a', 'b', ' '])).join(
				''
			);
			expect([source, text, ours(source, text)]).toEqual([source, text, native(source, text)]);
		}
	});

	it('stops a pattern that would take forever', () => {
		const end = Date.now() + 50;
		watch(() => Date.now() > end);
		expect(() => ours('^(a+)+$', `${'a'.repeat(40)}b`)).toThrow(Interrupted);
		expect(Date.now() - end).toBeLessThan(200);
	});

	it('refuses a pattern that unrolls too far', () => {
		expect(() => new Pattern('((a{1000}){1000}){1000}')).toThrow(PATTERN);
	});

	it.each(['(?i:a)', 'a{0,5000}b{0,5000}'])('says it does not run %s', (source) => {
		expect(native(source, 'a')).not.toBeNull();
		expect(() => new Pattern(source)).toThrow(PATTERN);
		expect(() => new Pattern('(')).toThrow(SyntaxError);
	});
});
