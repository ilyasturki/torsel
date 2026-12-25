import { expect, test } from 'vitest';

import { PUBLISHER } from './site.ts';

test.each(Object.entries(PUBLISHER))('the legal notice gives the publisher’s %s', (_, value) => {
	expect(value.trim()).not.toBe('');
});
