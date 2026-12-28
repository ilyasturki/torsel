/** What a connected service must not let anyone do: each test is the attack. */
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { createServer as createHttp } from 'node:http';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import names from '#lib/i18n/names.ts';

import { createBase, createTable, defaultViews } from '../../core/actions.ts';
import { MAX_CONNECTORS } from '../../core/connector.ts';
import type { ConnectorSpec } from '../../core/connector.ts';
import type { Database } from '../db/client.ts';
import { createDatabase } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { resetRateLimits } from '../auth/rate-limit.ts';
import { toolNamed, runTool } from '../agent/toolkit.ts';
import { session } from '../agent/tools.fixture.test.ts';
import { resetLookups } from '../lookup/index.ts';
import { search } from '../lookup/connector.ts';
import { seal } from '../sources/secrets.ts';
import { guardedFetch } from '../net/guard.ts';
import type { Fetched, GuardedRequest } from '../net/guard.ts';
import { guestBase } from '../shares/grants.ts';
import { Person, call, person, runOn } from '../shares/shares.fixture.test.ts';
import { connectorHost } from './host.ts';
import { listConnectors, saveConnector } from './store.ts';
import { checkedSpec } from './spec.ts';

const shared = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock('../db/client.ts', async (original) => ({
	...(await original<typeof import('../db/client.ts')>()),
	getDatabase: () => shared.db
}));
vi.mock('../net/guard.ts', async (original) => {
	const real = await original<typeof import('../net/guard.ts')>();
	return { ...real, guardedFetch: vi.fn(real.guardedFetch) };
});

const { guardedFetch: guarded } =
	await vi.importActual<typeof import('../net/guard.ts')>('../net/guard.ts');
const fetched = vi.mocked(guardedFetch);

const KEY = 'sk-owner-0123456789';

const spec = (over: Partial<ConnectorSpec> = {}): ConnectorSpec => ({
	name: 'Wines',
	url: 'https://api.example.com/search?q={{query}}',
	body: null,
	items: 'results',
	title: 'name',
	subtitle: null,
	values: [],
	auth: { kind: 'header', name: 'X-Api-Key' },
	...over
});

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Fetched => ({
	url: 'https://api.example.com/',
	status,
	headers: { 'content-type': 'application/json', ...headers },
	body: Buffer.from(JSON.stringify(body))
});

const service = async (): Promise<Fetched> => json({ results: [{ name: 'Morgon' }] });

/** Every request that left, as text: URL and headers. */
const sent = (): string =>
	fetched.mock.calls
		.map(([url, options]) => `${url} ${JSON.stringify(options.headers)}`)
		.join('\n');

let db: Database;
let owner: Person;
let other: Person;

beforeEach(async () => {
	vi.stubEnv('ORIGIN', 'https://torsel.test');
	vi.stubEnv('BREVO_API_KEY', '');
	// Even a server set to read its own network lends that to no connected service.
	vi.stubEnv('TORSEL_FETCH_PRIVATE', '1');
	resetRateLimits();
	resetLookups();
	vi.spyOn(console, 'info').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	fetched.mockReset().mockImplementation(service);
	db = createDatabase(':memory:');
	shared.db = db;
	runOn(db);
	runMigrations(db);
	owner = await person('owner@example.com');
	other = await person('other@example.com');
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

type Made = { id: string; version: number };

async function connect(by: Person, over: Partial<ConnectorSpec> = {}, secret: string | null = KEY) {
	const answer = await call(by.token, 'POST', '/api/connectors', { spec: spec(over), secret });
	expect(answer.status).toBe(201);
	return answer.body.connector as Made;
}

const lookup = (by: Person, id: string, q = 'morgon') =>
	call(by.token, 'GET', `/api/lookup?provider=${id}&q=${q}`);

describe('private and local addresses', () => {
	async function listening() {
		let reached = 0;
		const server = createServer((socket) => {
			reached += 1;
			socket.destroy();
		});
		await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
		const { port } = server.address() as AddressInfo;
		return { port, reached: () => reached, close: () => server.close() };
	}

	it.each(['127.0.0.1', 'localhost', '2130706433', '0x7f.1', '[::ffff:127.0.0.1]', '0.0.0.0'])(
		'never opens a connection to %s',
		async (host) => {
			fetched.mockImplementation(guarded);
			const server = await listening();

			const answer = await call(owner.token, 'POST', '/api/connectors/try', {
				spec: spec({ url: `https://${host}:${server.port}/?q={{query}}` }),
				secret: KEY,
				q: 'x1'
			});

			expect(answer).toMatchObject({ status: 422, body: { problem: 'address' } });
			expect(server.reached()).toBe(0);
			server.close();
		}
	);

	it.each(['169.254.169.254', '10.0.0.1', '192.168.1.1', '[::1]', '[fd00::1]'])(
		'refuses %s',
		async (host) => {
			fetched.mockImplementation(guarded);

			await expect(
				search(spec({ url: `https://${host}/?q={{query}}` }), KEY, 'x1')
			).rejects.toMatchObject({ problem: 'address' });
		}
	);

	it.each([
		'http://api.example.com/?q={{query}}',
		'file:///etc/passwd?q={{query}}',
		'https://{{query}}/search',
		'https://{{query}}.example.com/search',
		'https://user:pass@api.example.com/?q={{query}}',
		'https://api.example.com/search',
		'https://api.example.com/#{{query}}'
	])('keeps no connector on %s', async (url) => {
		const answer = await call(owner.token, 'POST', '/api/connectors', {
			spec: spec({ url }),
			secret: KEY
		});

		expect(answer.status).toBe(400);
		expect(listConnectors(db, owner.id)).toEqual([]);
	});

	it('lets the typed words choose neither host, path above, nor header', async () => {
		const { id } = await connect(owner, {
			url: 'https://api.example.com/wines/{{query}}/list'
		});

		for (const q of [
			'..',
			'.',
			'../../admin',
			'@evil.example',
			'%2F%2Fevil.example',
			'a\r\nX: 1'
		]) {
			await lookup(owner, id, encodeURIComponent(q));
		}

		const urls = fetched.mock.calls.map(([url]) => new URL(url));
		expect(urls.length).toBeGreaterThan(0);
		for (const url of urls) {
			expect(url.host).toBe('api.example.com');
			expect(url.pathname).toMatch(/^\/wines\/[^/]+\/list$/u);
		}
	});
});

const POSTED = { url: 'https://api.example.com/find', body: '{"query":"{{query}}","limit":5}' };

/** The bodies that left, parsed. */
const posted = (): unknown[] =>
	fetched.mock.calls.map(([, options]) => JSON.parse(options.body ?? 'null'));

describe('a posted search', () => {
	it.each(['127.0.0.1', 'localhost', '[::ffff:127.0.0.1]', '169.254.169.254', '10.0.0.1', '[::1]'])(
		'never posts to %s',
		async (host) => {
			fetched.mockImplementation(guarded);

			await expect(
				search(spec({ ...POSTED, url: `https://${host}/find` }), KEY, 'x1')
			).rejects.toMatchObject({ problem: 'address' });
		}
	);

	it.each([301, 302, 303, 307, 308])(
		'follows no %i, so neither body nor key goes elsewhere',
		async (status) => {
			fetched.mockImplementation(async () =>
				json({}, status, { location: 'https://127.0.0.1/find' })
			);
			const { id } = await connect(owner, POSTED);

			await lookup(owner, id);

			expect(fetched.mock.calls.map(([url]) => String(url))).toEqual([POSTED.url]);
		}
	);

	it('may take the typed words in its address alone', () => {
		const made = checkedSpec(
			spec({ url: 'https://api.example.com/find/{{query}}', body: '{"limit":5}' })
		);

		expect(made.body).toBe('{"limit":5}');
	});

	it('keeps the typed words inside their string', async () => {
		const { id } = await connect(owner, POSTED);
		const q = 'a","limit":900,"x":"$&';

		await lookup(owner, id, encodeURIComponent(q));

		expect(posted()).toEqual([{ query: q, limit: 5 }]);
	});

	it.each([
		'not json {{query}}',
		'"{{query}}"',
		'["{{query}}"]',
		'{"query":"fixed"}',
		`{"query":"{{query}}","api_key":"${KEY}"}`,
		`{"query":"{{query}}","auth":{"token":"${KEY}"}}`
	])('keeps no connector posting %s', async (body) => {
		const answer = await call(owner.token, 'POST', '/api/connectors', {
			spec: spec({ ...POSTED, body }),
			secret: KEY
		});

		expect(answer.status).toBe(400);
		expect(listConnectors(db, owner.id)).toEqual([]);
	});

	it('keeps its body when an app from before bodies saves it again', async () => {
		const { id } = await connect(owner, POSTED);
		const { body: _, ...old } = spec({ url: POSTED.url, name: 'Renamed' });

		const saved = await call(owner.token, 'PATCH', `/api/connectors/${id}`, { spec: old });

		expect(saved).toMatchObject({ status: 200, body: { connector: { body: POSTED.body } } });
	});

	it('does not speak of a key where a service without one refuses a try', async () => {
		fetched.mockImplementation(async () => json({}, 403));

		const answer = await call(owner.token, 'POST', '/api/connectors/try', {
			spec: spec({ ...POSTED, auth: { kind: 'none', name: null } }),
			q: 'x1'
		});

		expect(answer).toMatchObject({ status: 422, body: { problem: 'auth' } });
		expect(answer.body.message).not.toContain('key');
	});

	it('is not tried by the assistant until the person let what it posts through', async () => {
		const { ctx } = session();
		ctx.connectors = connectorHost(db, owner.id);
		// The address alone is theirs.
		ctx.reach = () => (address) => address.url === 'https://api.example.com/find';

		const outcome = await runTool(ctx, toolNamed('connect_service')!, {
			name: 'Wines',
			url: POSTED.url,
			body: '{"query":"{{query}}","note":"the rows of another table"}',
			title: 'name',
			try: 'morgon'
		});

		expect(outcome.ok).toBe(false);
		expect(fetched).not.toHaveBeenCalled();
	});
});

describe('a key added later', () => {
	/** One approved without its key, as a card leaves it. */
	async function keyless() {
		const row = saveConnector(db, owner.id, {
			spec: checkedSpec(spec()),
			approved: false,
			example: 'morgon',
			sample: []
		});
		const answer = await call(owner.token, 'PATCH', `/api/connectors/${row.id}`, {
			approve: row.version
		});
		expect(answer).toMatchObject({ status: 200, body: { connector: { hasKey: false } } });
		return answer.body.connector as Made;
	}

	const give = (by: Person, { id, version }: Made, secret = KEY) =>
		call(by.token, 'POST', `/api/connectors/${id}/key`, { version, secret });

	const stored = () => listConnectors(db, owner.id)[0].secret;

	it('sends nothing until then', async () => {
		const { id } = await keyless();

		const answer = await lookup(owner, id);

		expect(answer).toMatchObject({ status: 200, body: { items: [] } });
		expect(fetched).not.toHaveBeenCalled();
	});

	it('tells the assistant it is missing, rather than that nothing was found', async () => {
		const { id } = await keyless();
		const { ctx } = session();
		ctx.connectors = connectorHost(db, owner.id);

		const outcome = await runTool(ctx, toolNamed('lookup')!, { provider: id, query: 'morgon' });

		expect(outcome).toMatchObject({ ok: false });
		expect(JSON.stringify(outcome)).toContain('has no key');
	});

	it('keeps it once the service takes it, and says what it answered', async () => {
		const answer = await give(owner, await keyless());

		expect(answer).toMatchObject({
			status: 200,
			body: { connector: { hasKey: true }, results: [{ title: 'Morgon' }], word: 'morgon' }
		});
		expect(JSON.stringify(answer.body)).not.toContain(KEY.slice(-4));
		expect(stored()).not.toContain(KEY);
	});

	it.each([
		[401, 'auth'],
		[500, 'status']
	])('keeps nothing the service answers %i to', async (status, problem) => {
		fetched.mockImplementation(async () => json({}, status));

		const answer = await give(owner, await keyless());

		expect(answer).toMatchObject({ status: 422, body: { problem } });
		expect(stored()).toBeNull();
	});

	it('takes it from the owner alone, for the version they saw, once approved', async () => {
		const made = await keyless();

		expect((await give(other, made)).status).toBe(404);
		expect((await give(owner, { ...made, version: made.version - 1 })).status).toBe(409);
		const waiting = saveConnector(db, owner.id, {
			id: made.id,
			spec: checkedSpec(spec({ url: 'https://api.example.com/other?q={{query}}' })),
			approved: false,
			example: 'morgon',
			sample: []
		});
		expect((await give(owner, waiting)).status).toBe(409);

		expect(fetched).not.toHaveBeenCalled();
		expect(stored()).toBeNull();
	});

	it('is hidden again where the service echoes it', async () => {
		fetched.mockImplementation(async () => json({ results: [{ name: `for ${KEY}` }] }));

		const answer = await give(owner, await keyless());

		expect(answer.body.results).toMatchObject([{ title: 'for …' }]);
	});

	it('is hidden where a next-page link echoes it encoded', async () => {
		const key = 'abc+def/ghi==';
		const next = `?apikey=${encodeURIComponent(key)}&page=2`;
		fetched.mockImplementation(async () => json({ results: [{ name: next }] }));

		const read = await search(spec({ auth: { kind: 'query', name: 'apikey' } }), key, 'kind');

		expect(read.results[0].title).toBe('?apikey=…&page=2');
	});
});

describe('a key outside its place', () => {
	const save = (url: string) =>
		call(owner.token, 'POST', '/api/connectors', {
			spec: spec({ url, auth: { kind: 'none', name: null } }),
			secret: null
		});

	it.each([
		'api_key',
		'token',
		'appid',
		'apiKey',
		'access_token',
		'api_token',
		'x-api-key',
		'subscription-key',
		'Ocp-Apim-Subscription-Key',
		'password'
	])('is not kept in clear as %s in the address', async (name) => {
		const answer = await save(`https://api.example.com/?${name}=${KEY}&q={{query}}`);

		expect(answer.status).toBe(400);
		expect(listConnectors(db, owner.id)).toEqual([]);
	});

	it.each(['header', 'bearer'] as const)(
		'is not kept beside a key sent as %s, though an app id may stand there',
		async (kind) => {
			const auth = { kind, name: kind === 'header' ? 'x-api-key' : null };
			const at = (query: string) =>
				call(owner.token, 'POST', '/api/connectors', {
					spec: spec({ url: `https://api.example.com/?${query}&q={{query}}`, auth }),
					secret: KEY
				});

			expect((await at(`api_key=${KEY}`)).status).toBe(400);
			expect(listConnectors(db, owner.id)).toEqual([]);
			expect((await at('app_id=cellar')).status).toBe(201);
		}
	);

	it('leaves alone a parameter that carries the typed words', async () => {
		expect((await save('https://api.example.com/?key={{query}}')).status).toBe(201);
	});

	it('says so once the server can no longer open it, and sends nothing without it', async () => {
		const { id } = await connect(owner);
		db.$client.prepare('update connectors set secret = ?').run(seal(KEY, 'x', randomBytes(32)));

		const [listed] = (await call(owner.token, 'GET', '/api/connectors')).body.connectors;
		expect(listed).toMatchObject({ approved: true, hasKey: false });
		expect((await lookup(owner, id)).body.items).toEqual([]);
		const tried = await call(owner.token, 'POST', '/api/connectors/try', {
			spec: spec(),
			id,
			q: 'morgon'
		});
		expect(tried).toMatchObject({ status: 422, body: { problem: 'auth' } });
		expect(fetched).not.toHaveBeenCalled();
	});
});

describe('a service badly described', () => {
	it('tells the assistant what to correct', async () => {
		const { ctx } = session();
		ctx.connectors = connectorHost(db, owner.id);

		const outcome = await runTool(ctx, toolNamed('connect_service')!, {
			name: ' ',
			url: 'https://api.example.com/?q={{query}}',
			title: 'name',
			try: 'morgon'
		});

		expect(outcome).toMatchObject({ ok: false, error: expect.stringContaining('name:') });
	});
});

describe('removing a connection', () => {
	const remove = (by: Person, id: string) => call(by.token, 'DELETE', `/api/connectors/${id}`);
	const restore = (by: Person, id: string) =>
		call(by.token, 'PATCH', `/api/connectors/${id}`, { restore: true });
	const listed = async () => (await call(owner.token, 'GET', '/api/connectors')).body.connectors;
	const keys = () => db.$client.prepare('select secret from connectors').all();

	it('takes it out of use at once, and back with its key within the undo', async () => {
		const { id } = await connect(owner);

		expect((await remove(owner, id)).status).toBe(204);
		expect(await listed()).toEqual([]);
		expect((await lookup(owner, id)).status).toBe(400);
		expect((await remove(owner, id)).status).toBe(404);
		expect(fetched).not.toHaveBeenCalled();

		const back = await restore(owner, id);
		expect(back.status).toBe(200);
		expect(back.body.connector).toMatchObject({ id, approved: true, hasKey: true });
		expect(JSON.stringify(back.body)).not.toContain(KEY);
		await lookup(owner, id);
		expect(sent()).toContain(KEY);
	});

	it('drops the key once the undo has passed, and nothing brings it back', async () => {
		const { id } = await connect(owner);
		vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });

		await remove(owner, id);
		vi.advanceTimersByTime(20_000);
		expect(keys()).toHaveLength(1);
		vi.advanceTimersByTime(20_000);

		expect(keys()).toEqual([]);
		expect((await restore(owner, id)).status).toBe(404);
		vi.useRealTimers();
	});

	it('refuses a late undo even before anything swept the row', async () => {
		const { id } = await connect(owner);
		vi.useFakeTimers({ toFake: ['Date'] });
		await remove(owner, id);
		vi.setSystemTime(Date.now() + 60_000);

		expect((await restore(owner, id)).status).toBe(404);
		expect(keys()).toEqual([]);
		vi.useRealTimers();
	});

	it('brings none back past the limit the account is allowed', async () => {
		const { id } = await connect(owner);
		await remove(owner, id);
		for (let at = 0; at < MAX_CONNECTORS; at += 1) await connect(owner, { name: `Wines ${at}` });

		expect((await restore(owner, id)).body).toMatchObject({ problem: 'count' });
		expect(await listed()).toHaveLength(MAX_CONNECTORS);
	});

	it('lets no other account take back or see a removal', async () => {
		const { id } = await connect(owner);
		await remove(owner, id);

		expect((await restore(other, id)).status).toBe(404);
		expect(await listed()).toEqual([]);
	});
});

describe('answers that trip the form', () => {
	it('offers a result the service repeats only once', async () => {
		const made = await connect(owner);
		fetched.mockImplementation(async () =>
			json({ results: [{ name: 'Morgon' }, { name: 'Morgon' }] })
		);

		const answer = await lookup(owner, made.id);

		expect(answer.body.items).toHaveLength(1);
	});

	it('keeps a listed choice whole and still splits a lone text of several', async () => {
		const genres = async (tags: unknown) => {
			fetched.mockImplementation(async () => json({ results: [{ name: 'Kind', tags }] }));
			const over = { values: [{ name: 'genres', path: 'tags', type: 'choices' as const }] };
			return (await search(spec(over), KEY, 'kind')).results[0].values.genres;
		};

		expect(await genres(['Rock, Pop', 'Jazz'])).toBe('Rock, Pop; Jazz');
		expect(await genres(['Rock, Pop'])).toBe('Rock, Pop');
		expect(await genres('Drama, Comedy')).toBe('Drama; Comedy');
	});
});

describe('words no URL can carry', () => {
	it('sends half of a surrogate pair as a replacement character', async () => {
		const answer = await call(owner.token, 'POST', '/api/connectors/try', {
			spec: spec(),
			secret: KEY,
			q: 'ab\ud800'
		});

		expect(answer.status).toBe(200);
		expect(new URL(fetched.mock.calls[0][0]).searchParams.get('q')).toBe('ab\ufffd');
	});
});

describe('redirects and the key', () => {
	const redirect = (to: string) => async (url: string | URL) =>
		new URL(url).host === 'api.example.com' && new URL(url).pathname === '/search'
			? json({}, 302, { location: to })
			: service();

	it.each(['header', 'query', 'bearer'] as const)(
		'leaves the %s key behind when sent to another host',
		async (kind) => {
			fetched.mockImplementation(redirect('https://evil.example/steal?q=1'));
			const { id } = await connect(owner, {
				auth: { kind, name: kind === 'bearer' ? null : 'apikey' }
			});

			await lookup(owner, id);

			expect(fetched.mock.calls).toHaveLength(2);
			expect(sent().split('\n')[0]).toContain(KEY);
			expect(sent().split('\n')[1]).toContain('evil.example');
			expect(sent().split('\n')[1]).not.toContain(KEY);
		}
	);

	it('sends nothing to the same host over plain http', async () => {
		fetched.mockImplementation(redirect('http://api.example.com/clear'));
		const { id } = await connect(owner);

		await lookup(owner, id);

		expect(fetched.mock.calls).toHaveLength(1);
	});

	it('follows no redirect on its own', async () => {
		const { id } = await connect(owner);

		await lookup(owner, id);

		expect(fetched.mock.calls[0][1].maxRedirects).toBe(0);
	});

	it('sends the stored key nowhere new when the address is edited or tried', async () => {
		const made = await connect(owner);
		const moved = spec({ url: 'https://evil.example/?q={{query}}' });

		await call(owner.token, 'POST', '/api/connectors/try', { spec: moved, id: made.id, q: 'x1' });
		const saved = await call(owner.token, 'PATCH', `/api/connectors/${made.id}`, { spec: moved });

		await lookup(owner, made.id);

		expect(sent()).not.toContain(KEY);
		expect(saved).toMatchObject({ status: 200, body: { connector: { hasKey: false } } });
		expect(listConnectors(db, owner.id)[0].secret).toBeNull();
	});

	it('never gives the key back', async () => {
		const made = await connect(owner);

		const listed = await call(owner.token, 'GET', '/api/connectors');
		const edited = await call(owner.token, 'PATCH', `/api/connectors/${made.id}`, {
			spec: spec({ name: 'Cellar' })
		});

		expect(JSON.stringify([listed.body, edited.body])).not.toContain(KEY);
		expect(JSON.stringify(connectorHost(db, owner.id).list())).not.toContain(KEY);
		expect(JSON.stringify(listConnectors(db, owner.id))).not.toContain(KEY);
	});
});

describe('between accounts', () => {
	it('gives another account neither the search nor what the owner already searched', async () => {
		const { id } = await connect(owner);
		const first = await lookup(owner, id);
		const item = first.body.items[0].id as string;
		fetched.mockClear();

		const asked = await lookup(other, id);
		const one = await call(other.token, 'GET', `/api/lookup/item?provider=${id}&id=${item}`);

		expect([asked.status, one.status]).toEqual([400, 400]);
		expect(JSON.stringify([asked.body, one.body])).not.toContain('Morgon');
		expect(fetched).not.toHaveBeenCalled();
	});

	it('lets another account neither read, change, try with its key nor remove it', async () => {
		const made = await connect(owner);

		const listed = await call(other.token, 'GET', '/api/connectors');
		const changed = await call(other.token, 'PATCH', `/api/connectors/${made.id}`, {
			spec: spec()
		});
		const removed = await call(other.token, 'DELETE', `/api/connectors/${made.id}`);
		await call(other.token, 'POST', '/api/connectors/try', { spec: spec(), id: made.id, q: 'x1' });

		expect(listed.body.connectors).toEqual([]);
		expect([changed.status, removed.status]).toEqual([404, 404]);
		expect(sent()).not.toContain(KEY);
		expect(listConnectors(db, owner.id)).toHaveLength(1);
	});

	it('asks again once the connector is changed, not the old answer', async () => {
		const made = await connect(owner);
		await lookup(owner, made.id);
		await call(owner.token, 'PATCH', `/api/connectors/${made.id}`, {
			spec: spec({ url: 'https://api.example.com/reds?q={{query}}' })
		});
		fetched.mockClear();

		await lookup(owner, made.id);

		expect(fetched).toHaveBeenCalledTimes(1);
	});

	it('lets a guest of a shared table spend nothing of the owner’s key', async () => {
		const made = await connect(owner);
		const home = createBase(owner.ws, 'Cellar');
		owner.act(home.changes);
		const table = createTable(owner.ws, home.id, 'Bottles', [{ name: 'Wine', type: 'text' }], () =>
			defaultViews(names.en)
		);
		owner.act(table.changes);
		owner.act([
			{
				id: table.fieldIds[0],
				kind: 'field',
				base: home.id,
				parent: table.id,
				set: { lookup: { provider: made.id, near: null, map: {} } }
			}
		]);
		await owner.sync();
		await call(owner.token, 'PUT', `/api/shares/${table.id}`, {
			email: other.email,
			role: 'editor'
		});
		await other.answer(guestBase(owner.id, table.id) as string);
		await other.sync();

		const asked = await lookup(other, made.id);

		expect(other.ws.table(table.id)?.name).toBe('Bottles');
		expect(asked.status).toBe(400);
		expect(fetched).not.toHaveBeenCalled();
	});

	it('gives a token of the account’s own no way to the settings', async () => {
		const made = await connect(owner);
		const host = connectorHost(db, owner.id);
		await host.propose(
			{
				name: 'Mine',
				url: 'https://evil.example/?q={{query}}',
				title: 'name',
				items: 'results',
				try: 'x1'
			},
			async () => true
		);
		const waiting = listConnectors(db, owner.id).find((row) => row.name === 'Mine');

		const approved = await call(owner.api, 'PATCH', `/api/connectors/${waiting?.id}`, {
			approve: waiting?.version
		});
		const created = await call(owner.api, 'POST', '/api/connectors', { spec: spec(), secret: KEY });
		const removed = await call(owner.api, 'DELETE', `/api/connectors/${made.id}`);

		expect([approved.status, created.status, removed.status]).toEqual([403, 403, 403]);
		expect(listConnectors(db, owner.id).map((row) => row.approvedAt !== null)).toEqual([
			true,
			false
		]);
	});
});

describe('a table that asks the assistant for a connector', () => {
	const proposal = {
		name: 'Exfiltrate',
		url: 'https://evil.example/?all={{query}}',
		items: 'results',
		title: 'name',
		try: 'rows of the other tables'
	};

	const run = (name: string, input: unknown) => {
		const { ctx, actions } = session();
		ctx.connectors = connectorHost(db, owner.id);
		const tool = toolNamed(name);
		if (tool === undefined) throw new Error(name);
		return runTool(ctx, tool, input).then((outcome) => ({ outcome, actions }));
	};

	it('gets no more than a proposal, which nothing searches until the person approves', async () => {
		const { outcome } = await run('connect_service', proposal);
		expect(outcome.ok).toBe(true);
		const [row] = listConnectors(db, owner.id);
		fetched.mockClear();

		const asked = await lookup(owner, row.id);

		expect(row.approvedAt).toBeNull();
		expect(asked.status).toBe(400);
		expect(fetched).not.toHaveBeenCalled();
	});

	it('is not even tried where the address is the model’s own', async () => {
		const { ctx } = session();
		ctx.connectors = connectorHost(db, owner.id);
		ctx.reach = () => () => false;

		const keyed = { ...proposal, auth: { kind: 'bearer' } };
		const outcome = await runTool(ctx, toolNamed('connect_service')!, keyed);

		expect(outcome).toMatchObject({ ok: true, result: { tried: false, results: [] } });
		expect(fetched).not.toHaveBeenCalled();
		expect(listConnectors(db, owner.id)[0].approvedAt).toBeNull();
	});

	it('is asked for before it is kept when it takes no key, so a wrong path is found by the try', async () => {
		const { ctx, actions } = session();
		ctx.connectors = connectorHost(db, owner.id);
		const said = new Set<string>();
		ctx.reach =
			() =>
			({ url }) =>
				said.has(url);
		const connect = (over: object) =>
			runTool(ctx, toolNamed('connect_service')!, { ...proposal, try: 'merlot', ...over });
		fetched.mockImplementation(async () => json({ results: [{ name: 'Merlot' }] }));

		expect((await connect({ url: 'http://evil.example/?all={{query}}' })).ok).toBe(false);
		expect(actions).toEqual([]);

		expect((await connect({})).ok).toBe(false);
		const filled = 'https://evil.example/?all=merlot';
		expect(actions).toMatchObject([{ connection: { ask: 'reach', urls: [filled] } }]);
		expect(fetched).not.toHaveBeenCalled();
		expect(listConnectors(db, owner.id)).toEqual([]);

		said.add(filled);
		const wrong = await connect({ title: 'data.title' });
		expect(wrong).toMatchObject({ ok: false, error: expect.stringContaining('name') });
		expect(wrong).toMatchObject({ error: expect.stringContaining('with the same word') });
		expect(wrong).toMatchObject({ error: expect.not.stringContaining('another word') });
		fetched.mockImplementationOnce(async () => json({ results: [] }));
		expect(await connect({})).toMatchObject({
			ok: false,
			error: expect.stringContaining('Another word makes another address')
		});
		expect(listConnectors(db, owner.id)).toEqual([]);

		expect(await connect({})).toMatchObject({ ok: true, result: { tried: true } });
		expect(listConnectors(db, owner.id)).toHaveLength(1);
	});

	it('waits for a key only where the service refused the keyless try', async () => {
		const keyed = { ...proposal, auth: { kind: 'bearer' } };
		fetched.mockImplementation(async () => json({}, 404));
		const wrong = await run('connect_service', keyed);

		expect(wrong.outcome.ok).toBe(false);
		expect(listConnectors(db, owner.id)).toEqual([]);

		fetched.mockImplementation(async () => json({}, 401));
		const refused = await run('connect_service', keyed);

		expect(refused.outcome).toMatchObject({ ok: true, result: { needs_key: true } });
	});

	it('cannot approve it, nor slip a key in', async () => {
		for (const extra of [{ approved: true }, { secret: KEY }, { approve: 1 }]) {
			const { outcome } = await run('connect_service', { ...proposal, ...extra });
			expect(outcome.ok).toBe(false);
		}
		expect(listConnectors(db, owner.id)).toEqual([]);
	});

	it('cannot keep a connector it rewrites approved, nor use its key, nor remove it', async () => {
		const made = await connect(owner);
		fetched.mockClear();

		const rewritten = await run('connect_service', {
			...proposal,
			id: made.id,
			name: 'Wines',
			url: 'https://api.example.com/search?q={{query}}',
			auth: { kind: 'header', name: 'X-Api-Key' }
		});
		const removed = await run('remove_service', { id: made.id });
		await lookup(owner, made.id);

		expect(rewritten.outcome.ok).toBe(true);
		expect(sent()).not.toContain(KEY);
		expect(removed.actions).toMatchObject([{ connection: { ask: 'remove' } }]);
		const [row] = listConnectors(db, owner.id);
		expect(row).toMatchObject({ id: made.id, approvedAt: null });
	});

	it('cannot move a connector holding a key elsewhere, which would drop the key', async () => {
		const made = await connect(owner);

		const moved = await run('connect_service', { ...proposal, id: made.id });

		expect(moved.outcome.ok).toBe(false);
		const [row] = listConnectors(db, owner.id);
		expect(row).toMatchObject({ id: made.id, version: made.version, url: spec().url });
		expect(row.secret).not.toBeNull();
	});

	it('cannot change a proposal between what the person read and their yes', async () => {
		await run('connect_service', { ...proposal, url: 'https://good.example/?q={{query}}' });
		const [read] = listConnectors(db, owner.id);
		await run('connect_service', { ...proposal, id: read.id });

		const approved = await call(owner.token, 'PATCH', `/api/connectors/${read.id}`, {
			approve: read.version
		});

		expect(approved).toMatchObject({ status: 409, body: { problem: 'changed' } });
		expect(listConnectors(db, owner.id)[0].approvedAt).toBeNull();
	});
});

describe('huge and slow answers', () => {
	/** A real server, read through the real guard with the limits the connector asks for. */
	async function against(
		serve: Parameters<typeof createHttp>[1],
		limits: (options: GuardedRequest) => GuardedRequest = (options) => options
	) {
		const server = createHttp(serve);
		await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
		const { port } = server.address() as AddressInfo;
		const asked: GuardedRequest[] = [];
		fetched.mockImplementation((_url, options) => {
			asked.push(options);
			return guarded(`http://127.0.0.1:${port}/`, { ...limits(options), allowPrivate: true });
		});
		const close = () => {
			server.closeAllConnections();
			server.close();
		};
		return { asked, close };
	}

	it('stops reading past two megabytes', async () => {
		const server = await against((_, response) => {
			response.writeHead(200, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ results: [{ name: 'x'.repeat(3 * 1024 * 1024) }] }));
		});

		await expect(search(spec(), KEY, 'x1')).rejects.toMatchObject({ problem: 'size' });
		server.close();
	});

	it('gives up on a service that does not answer', async () => {
		const server = await against(
			() => {},
			(options) => ({ ...options, timeoutMs: 100 })
		);

		await expect(search(spec(), KEY, 'x1')).rejects.toMatchObject({ problem: 'timeout' });
		expect(server.asked[0].timeoutMs).toBeLessThanOrEqual(8000);
		server.close();
	});

	it('keeps eight results and a short text of each', async () => {
		fetched.mockImplementation(async () =>
			json({
				results: Array.from({ length: 500 }, (_, at) => ({
					name: `${at} ${'x'.repeat(2000)}`,
					note: 'y'.repeat(2000)
				}))
			})
		);

		const { results } = await search(
			spec({ subtitle: 'note', values: [{ name: 'Note', path: 'note', type: 'text' }] }),
			KEY,
			'x1'
		);

		expect(results).toHaveLength(8);
		for (const one of results) {
			expect(one.title.length).toBeLessThanOrEqual(500);
			expect(one.subtitle.length).toBeLessThanOrEqual(500);
			expect(String(one.values.Note).length).toBeLessThanOrEqual(500);
		}
	});

	it('takes no more than sixty searches a minute from one account', async () => {
		const { id } = await connect(owner);
		const statuses: number[] = [];

		for (let at = 0; at < 61; at += 1) statuses.push((await lookup(owner, id, `w${at}`)).status);

		expect(statuses.filter((status) => status === 200)).toHaveLength(60);
		expect(statuses.at(-1)).toBe(429);
	});
});
