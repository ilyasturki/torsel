import { expect, test } from 'vitest';

import { PUBLISHER } from './site.ts';

const { address, phone, siret, vat } = PUBLISHER;

test.each(Object.entries({ address, phone, siret, vatEn: vat.en, vatFr: vat.fr }))(
	'the legal notice gives the publisher’s %s',
	(_, value) => {
		expect(value.trim()).not.toBe('');
	}
);
