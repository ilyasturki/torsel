import { describe, expect, it } from 'vitest';

import { isAddress } from './values.ts';

describe('an address', () => {
	it.each([
		['https://example.com/a?b=1', true],
		['http://example.com', false],
		['see https://example.com', false],
		['https://', false],
		[42, false]
	])('%s: %s', (value, address) => {
		expect(isAddress(value)).toBe(address);
	});
});
