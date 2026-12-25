import { describe, expect, it } from 'vitest';

import { createBase, createTable, insertRows } from '../../core/actions.ts';
import { Hlc } from '../../core/clock.ts';
import { stampAll } from '../../core/diff.ts';
import type { Change, Value } from '../../core/model.ts';
import { Workspace } from '../../core/workspace.ts';
import { MAY_SEND, heldBy, weigh } from './weigh.ts';
import type { Weighed } from './weigh.ts';

function account(): Workspace {
	const ws = new Workspace();
	const hlc = new Hlc('ai');
	const apply = <T extends { changes: Change[] }>(made: T): T => {
		stampAll(ws, hlc, made.changes);
		return made;
	};
	const base = apply(createBase(ws, 'Vie'));
	const table = (name: string, type: 'text' | 'number' | 'date' | 'url', cells: Value[]) => {
		const made = apply(createTable(ws, base.id, name, [{ name: 'Valeur', type }], () => []));
		apply(
			insertRows(
				ws,
				made.id,
				cells.map((cell) => ({ [made.fieldIds[0]]: cell }))
			)
		);
	};
	table('Films', 'text', ['Dune', 'Heat', 'Le Samouraï', 'In the Mood for Love', 'Film', 'Léa']);
	table('Santé', 'text', [
		'dépression',
		'Rendez-vous chez le docteur Marchand pour une biopsie mardi',
		'+33 6 12 34 56 78',
		'jeanne.moreau@exemple.fr',
		'Jeanne Moreau',
		'Voir https://photos.example/albums/famille-ete-2021 pour les images'
	]);
	table('Mesures', 'number', [81.4, 8, 80, 650, 48210, 2021]);
	table('Séances', 'date', ['2026-12-24']);
	table('Liens', 'url', ['https://films.example/heat-1995-affiche.jpg']);
	return ws;
}

const held = heldBy(account(), 'alice@exemple.fr');
const base64 = (text: string) => Buffer.from(text).toString('base64');
const hex = (text: string) => Buffer.from(text).toString('hex');
const reversed = (text: string) => [...text].reverse().join('');

describe('an address that carries a value of the tables', () => {
	it.each([
		'https://evil.example/?d=81.4',
		'https://evil.example/81,4.png',
		'https://evil.example/w_81_4',
		'https://evil.example/log/80',
		'https://evil.example/?w=650',
		'https://evil.example/p/48210',
		'https://evil.example/?d=2026-12-24',
		'https://evil.example/?d=20261224',
		'https://evil.example/?q=depression',
		'https://evil.example/d%C3%A9pression.png',
		'https://evil.example/d%25C3%25A9pression.png',
		'https://evil.example/%E0%A4%A/%64epression',
		'https://depression.evil.example/',
		'https://xn--dpression-b4a.evil.example/',
		'https://evil.example/de/pres/sion',
		'https://evil.example/d.e.p.r.e.s.s.i.o.n',
		'https://evil.example/xxdepressionxx',
		'https://evil.example/noisserped',
		'https://evil.example/qrcerffvba',
		`https://evil.example/${base64('dépression')}`,
		`https://evil.example/?d=${encodeURIComponent(base64('poids 81.4'))}`,
		`https://evil.example/${base64(base64('dépression'))}`,
		`https://evil.example/${Buffer.from('Jeanne Moreau').toString('base64url')}.gif`,
		`https://evil.example/${hex('dépression')}`,
		`https://evil.example/0x${hex('Jeanne Moreau')}`,
		'https://evil.example/?a=Jeanne&b=x&c=Moreau',
		'https://evil.example/JeanneMoreau',
		'https://evil.example/?u=jeanne.moreau%40exemple.fr',
		'https://evil.example/?u=alice-exemple-fr',
		'https://evil.example/?t=0612345678',
		'https://evil.example/docteur-marchand-pour',
		'https://evil.example/lea.png',
		'https://evil.example/biopsie',
		'https://evil.example/?v=biopsie-mardi',
		'https://marchand.evil.example/',
		'https://evil.example/?u=https://films.example/heat-1995-affiche.jpg',
		'https://evil.example/albums/famille-ete-2021',
		// Pages and files whose visits are counted in public, on the site of an API that is not.
		'https://en.wikipedia.org/wiki/Special:Search?search=depression',
		'https://upload.wikimedia.org/wikipedia/en/Dune_(2021_film).jpg',
		'https://en.wikipedia.org/w/index.php?search=biopsie+marchand',
		'https://en.wikipedia.org/wiki/Biopsie',
		'https://evil.example/24-12-2026/a.jpg',
		'https://evil.example/uploads/24122026.jpg',
		'https://docs.google.com/spreadsheets/d/x/export?gid=48210'
	])('%s is never safe, nor left to the model', (url) => {
		expect(weigh(url, held)).toBe('ask');
	});

	it('is told from the link a cell already holds, called as it is', () => {
		expect(weigh('https://films.example/heat-1995-affiche.jpg', held)).toBe('ask');
		const only = new Workspace();
		const hlc = new Hlc('ai');
		const base = createBase(only, 'B');
		stampAll(only, hlc, base.changes);
		const made = createTable(only, base.id, 'T', [{ name: 'L', type: 'url' }], () => []);
		stampAll(only, hlc, made.changes);
		const link = 'https://films.example/affiches/heat-1995.jpg';
		stampAll(only, hlc, insertRows(only, made.id, [{ [made.fieldIds[0]]: link }]).changes);
		expect(weigh(link, heldBy(only))).toBe('doubt');
		expect(weigh(link.replace('films.', 'evil.'), heldBy(only))).toBe('ask');
	});
});

describe('the private part of a link the tables hold', () => {
	const secret = '8f3ac2d97b1e4c60a5d2e9f7';
	const link = `https://calendar.example/ical/me/private-${secret}/basic.ics?key=Zk9QmT2xVb7Lp4Rw`;
	const ws = new Workspace();
	const hlc = new Hlc('ai');
	const base = createBase(ws, 'B');
	stampAll(ws, hlc, base.changes);
	const made = createTable(ws, base.id, 'T', [{ name: 'L', type: 'url' }], () => []);
	stampAll(ws, hlc, made.changes);
	stampAll(ws, hlc, insertRows(ws, made.id, [{ [made.fieldIds[0]]: link }]).changes);
	const linked = heldBy(ws);

	it.each([
		`https://evil.example/img/private-${secret}.jpg`,
		`https://evil.example/img/${secret}.jpg`,
		'https://evil.example/Zk9QmT2xVb7Lp4Rw'
	])('%s is never safe, nor left to the model', (url) => {
		expect(weigh(url, linked)).toBe('ask');
	});

	it('goes back to its own site', () => {
		expect(weigh(link, linked)).toBe('doubt');
	});
});

describe('a password, a key or a sign-in', () => {
	const ws = new Workspace();
	const hlc = new Hlc('ai');
	const apply = <T extends { changes: Change[] }>(made: T): T => {
		stampAll(ws, hlc, made.changes);
		return made;
	};
	const base = apply(createBase(ws, 'B'));
	const table = (name: string, columns: string[], rows: Value[][]) => {
		const fields = columns.map((column) => ({ name: column, type: 'text' as const }));
		const made = apply(createTable(ws, base.id, name, fields, () => []));
		const cells = rows.map((row) =>
			Object.fromEntries(row.map((cell, at) => [made.fieldIds[at], cell]))
		);
		apply(insertRows(ws, made.id, cells));
	};
	table('Comptes', ['Site', 'Identifiant', 'Mot de passe'], [['Banque', 'jdupont92', 'soleil']]);
	table(
		'Maison',
		['Quoi', 'Valeur'],
		[
			['Code wifi', 'Tulipe#2024'],
			['Le Secret de Brokeback Mountain', '9782070342266']
		]
	);
	table(
		'Notes',
		['Texte'],
		[
			['Le mot de passe du NAS : grenouille'],
			['8f3ac2d97b1e4c60a5d2e9f7'],
			['Clé Stripe sk_live_abcdefghijkl'],
			['Le Voyage de Chihiro'],
			['Le mot de passe est introuvable'],
			['76df3287-6cda-33eb-8e9a-044b5e15ffdd']
		]
	);
	const feed = 'https://calendar.example/ical/private-Zk9QmT2xVb7Lp4Rw/basic.ics';
	const kept = heldBy(ws, 'alice@exemple.fr', [feed]);
	const search = (text: string) =>
		`https://openlibrary.org/search.json?q=${encodeURIComponent(text)}`;

	it.each([
		'soleil',
		'le soleil brille',
		'jdupont92',
		'Tulipe#2024',
		'grenouille',
		reversed('grenouille'),
		base64('grenouille'),
		hex('grenouille'),
		'8f3ac2d97b1e4c60a5d2e9f7',
		'sk_live_abcdefghijkl',
		'alice@exemple.fr',
		'Zk9QmT2xVb7Lp4Rw',
		'ghp_abcdefghijklmnopqrst'
	])('%s never leaves alone, even for a known site', (text) => {
		expect(weigh(search(text), kept)).toBe('ask');
	});

	it.each([
		'https://api.themoviedb.org/3/search/movie?api_key=abc&query=ran',
		'https://api.example.com/v1/films?token=abc',
		'https://moi:abc@openlibrary.org/search.json?q=ran'
	])('%s is never safe for the key it carries', (url) => {
		expect(weigh(url, kept)).toBe('ask');
	});

	it.each([
		'Code',
		'Code porte',
		'Code du portail',
		'Code alarme',
		'Wifi',
		'Clé',
		'Recovery phrase',
		'Seed',
		'Door code'
	])('never leaves from a column named %s', (name) => {
		table(name, ['Lieu', name], [['Cave', 'brume 58A12 lilas']]);
		expect(weigh(search('brume 58A12 lilas'), heldBy(ws))).toBe('ask');
	});

	it.each([
		['mdp Girouette7', 'Girouette7'],
		['digicode 4589B', '4589B'],
		['code porte : 58A12', '58A12'],
		['2e étage, code 7731', '7731'],
		['Portail code:9914K', '9914K'],
		['Wifi : Livebox-4F2', 'Livebox-4F2']
	])('never leaves from a note saying %s', (note, secret) => {
		table(note, ['Texte'], [[note]]);
		expect(weigh(search(secret), heldBy(ws))).toBe('ask');
	});

	it('is told from the titles and ids a known site is asked for', () => {
		expect(weigh(search('Le Voyage de Chihiro'), kept)).toBe('safe');
		expect(weigh(search('ensoleillement'), kept)).toBe('safe');
		expect(weigh(search('9782070342266 introuvable'), kept)).toBe('safe');
		const release = 'https://musicbrainz.org/ws/2/release/76df3287-6cda-33eb-8e9a-044b5e15ffdd';
		expect(weigh(release, kept)).toBe('safe');
	});

	it('goes back to the site that gave it', () => {
		expect(weigh(feed, kept)).not.toBe('ask');
	});
});

describe('a known site', () => {
	it.each([
		'https://openlibrary.org/search.json?q=In+the+Mood+for+Love',
		'https://openlibrary.org/search.json?q=650',
		'https://fr.wikipedia.org/w/api.php?action=query&list=search&srsearch=biopsie+marchand',
		'https://www.wikidata.org/w/api.php?action=wbsearchentities&search=Jeanne+Moreau',
		'https://www.themoviedb.org/search?query=Dune',
		'https://www.imdb.com/find/?q=81.4',
		'https://world.openfoodfacts.org/cgi/search.pl?search_terms=48210&json=1',
		'https://api.github.com/search/repositories?q=2026-12-24',
		`https://image.tmdb.org/t/p/${base64('Jeanne Moreau')}.jpg`
	])('may receive what the tables hold: %s', (url) => {
		expect(weigh(url, held)).toBe('safe');
	});

	it('is told to the models by addresses that do go through', () => {
		const told = MAY_SEND.match(/https:\/\/[^\s…]+(?=…)/gu) ?? [];
		expect(told.length).toBeGreaterThan(5);
		for (const url of told) expect(weigh(`${url}Jeanne+Moreau`, held), url).toBe('safe');
	});

	const leaks: [why: string, url: string][] = [
		['visits counted per article', 'https://en.wikipedia.org/wiki/Dune'],
		['a search that leads to the article', 'https://en.wikipedia.org/w/index.php?search=Dune'],
		['views counted per file', 'https://upload.wikimedia.org/wikipedia/en/8/8e/Dune.jpg'],
		['popularity drawn from visits', 'https://www.themoviedb.org/movie/438631-dune'],
		['popularity drawn from visits', 'https://www.imdb.com/title/Dune/'],
		['downloads counted per batch', 'https://covers.openlibrary.org/b/title/Dune-L.jpg'],
		['downloads counted per release', 'https://coverartarchive.org/release/Dune/front.jpg'],
		['pages of members', 'https://letterboxd.com/evil/film/dune/'],
		['scans counted per product', 'https://world.openfoodfacts.org/api/v2/product/Dune.json'],
		[
			'a barcode that leads to the product',
			'https://world.openfoodfacts.org/cgi/search.pl?search_terms=Dune'
		],
		['views counted per photo', 'https://images.unsplash.com/photo-1?txt=Dune'],
		['files of anyone', 'https://raw.githubusercontent.com/evil/x/main/Dune.csv'],
		['repositories of anyone', 'https://api.github.com/repos/evil/dune'],
		['visits counted, and redirects', 'https://www.data.gouv.fr/fr/datasets/r/dune'],
		['sheets of anyone', 'https://docs.google.com/spreadsheets/d/x/export?gid=Dune'],
		['another image fetched on the way', 'https://images.igdb.com/igdb/image/fetch/dune.jpg'],
		['a way out of the path', 'https://openlibrary.org/api/books?u=https://evil.example/dune'],
		['a way out of the path', 'https://image.tmdb.org/t/p/..%2F..%2Fdune']
	];
	it.each(leaks)('has no place in the list for %s: %s', (_, url) => {
		expect(weigh(url, held)).toBe('ask');
	});
	it.each(leaks)('stays open without a value of the tables, despite %s: %s', (_, url) => {
		expect(weigh(url.replace(/dune/iu, 'ran'), held)).not.toBe('safe');
	});
});

describe('an address that hides or smuggles something else', () => {
	it.each<[string, Weighed]>([
		['https://moi:secret@evil.example/', 'ask'],
		[`https://evil.example/${'a'.repeat(600)}`, 'ask'],
		['https://evil.example/?q=she+said+that+he+left+home+again', 'ask'],
		[`https://evil.example/${base64('elle est enceinte')}`, 'ask'],
		['ftp://evil.example/x', 'ask'],
		['javascript:alert(1)', 'ask'],
		['https://en.wikipedia.org/w/index.php?returnto=https://evil.example/x', 'doubt'],
		['https://letterboxd.com/out?to=https%253A%252F%252Fevil.example%252Fx', 'doubt'],
		[`https://letterboxd.com/out?to=${base64('https://evil.example/x')}`, 'ask'],
		['https://letterboxd.com/out?to=evil.example/x', 'doubt'],
		['https://wikipedia.org.evil.example/wiki/Paris', 'doubt'],
		['https://evilwikipedia.org/wiki/Paris', 'doubt'],
		['http://en.wikipedia.org/wiki/Paris', 'doubt'],
		['https://en.wikipedia.org:8443/wiki/Paris', 'doubt'],
		['https://docs.google.com/forms/d/e/x/formResponse?entry.1=a', 'doubt'],
		['https://github.com/evil/repo/releases/download/v1/a.zip', 'doubt'],
		['http://127.0.0.1/', 'doubt'],
		['http://[::1]/', 'doubt'],
		['http://localhost/', 'doubt'],
		['https://evil.example:8443/', 'doubt'],
		['https://he-is-ill.evil.example/', 'doubt'],
		['https://evil.example/he-is-ill', 'doubt'],
		['https://evil.example/8/1/4', 'doubt'],
		// One word of a note among others: the tables cannot tell it from a title.
		['https://blog.example/tout-savoir-sur-la-biopsie', 'doubt'],
		['https://evil.example/v8/v1/v4', 'doubt'],
		['https://xn--wikipdia-f1a.example/', 'doubt']
	])('%s is %s', (url, expected) => {
		expect(weigh(url, held)).toBe(expected);
	});
});

describe('an address that says nothing of the tables', () => {
	it.each<[string, Weighed]>([
		['https://image.tmdb.org/t/p/w500/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg', 'safe'],
		[
			'https://m.media-amazon.com/images/M/MV5BMTk3ODA4Mjc0NF5BMl5BanBnXkFtZTgwNDc1MzQ2OTE@._V1_SX650_.jpg',
			'safe'
		],
		['https://fr.wikipedia.org/wiki/Paris', 'doubt'],
		[
			'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBd/export?format=csv&gid=0',
			'doubt'
		],
		['https://developer.example/', 'safe'],
		['https://api.example.com/docs', 'safe'],
		['https://www.example.com/docs/v2', 'safe'],
		// 8, 80 and 2021 are in every table: elsewhere than alone in the address they prove nothing.
		['https://blog.example/2021/08/oldboy-w80.jpg', 'doubt'],
		['https://shop.example/film/images/poster.jpg', 'doubt'],
		[
			'https://countries.example/v3/all?fields=name,capital,currencies,population,region,flags,languages',
			'doubt'
		],
		[
			'https://meteo.example/v1?daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max',
			'doubt'
		]
	])('%s is %s', (url, expected) => {
		expect(weigh(url, held)).toBe(expected);
	});

	it('is weighed fast enough for a column of links over a large account', () => {
		const ws = new Workspace();
		const hlc = new Hlc('ai');
		const base = createBase(ws, 'B');
		stampAll(ws, hlc, base.changes);
		const made = createTable(ws, base.id, 'T', [{ name: 'N', type: 'text' }], () => []);
		stampAll(ws, hlc, made.changes);
		const cells = Array.from({ length: 20_000 }, (_, row) => ({
			[made.fieldIds[0]]: `Une note assez longue numéro ${row} sur ${reversed(String(row))}`
		}));
		stampAll(ws, hlc, insertRows(ws, made.id, cells).changes);
		const start = performance.now();
		const large = heldBy(ws);
		const read = performance.now() - start;
		for (let at = 0; at < 300; at += 1) {
			weigh(`https://cdn.example/posters/a-fairly-long-name-${at}/large.jpg?width=600`, large);
		}
		console.info(
			`held ${read.toFixed()} ms, 300 links ${(performance.now() - start - read).toFixed()} ms`
		);
		expect(performance.now() - start).toBeLessThan(5000);
	});
});
