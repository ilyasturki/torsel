// Test support: the providers' recorded answers, standing in for the network.
import type { guardedFetch } from '../net/guard.ts';
import ban from './fixtures/ban.json' with { type: 'json' };
import offProduct from './fixtures/off-product.json' with { type: 'json' };
import offSearch from './fixtures/off-search.json' with { type: 'json' };
import openlibrary from './fixtures/openlibrary.json' with { type: 'json' };
import overpass from './fixtures/overpass.json' with { type: 'json' };
import photonStreets from './fixtures/photon-streets.json' with { type: 'json' };
import photon from './fixtures/photon.json' with { type: 'json' };
import register from './fixtures/register.json' with { type: 'json' };
import reverse from './fixtures/reverse.json' with { type: 'json' };
import claims from './fixtures/wikidata-claims.json' with { type: 'json' };
import labels from './fixtures/wikidata-labels.json' with { type: 'json' };
import names from './fixtures/wikidata-names.json' with { type: 'json' };
import found from './fixtures/wikidata-search.json' with { type: 'json' };

function answerTo(url: URL): unknown {
	const params = url.searchParams;
	switch (url.host) {
		case 'data.geopf.fr':
			return url.pathname.endsWith('/reverse') ? reverse : ban;
		case 'recherche-entreprises.api.gouv.fr':
			return register;
		case 'photon.komoot.io':
			return params.has('layer') ? photonStreets : photon;
		case 'overpass-api.de':
			return overpass;
		case 'search.openfoodfacts.org':
			return offSearch;
		case 'world.openfoodfacts.org':
			return offProduct;
		case 'openlibrary.org':
			return openlibrary;
		default:
			if (params.get('action') === 'query') return found;
			if (params.get('props') === 'labels|claims') return claims;
			return params.get('props') === 'labels' ? labels : names;
	}
}

export function answers(body: unknown, status = 200): typeof guardedFetch {
	return async (url) => ({
		url: String(url),
		status,
		headers: {},
		body: Buffer.from(JSON.stringify(body))
	});
}

export const recorded: typeof guardedFetch = (url, options) =>
	answers(answerTo(url as URL))(url, options);
