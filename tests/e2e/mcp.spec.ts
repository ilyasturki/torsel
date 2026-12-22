import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import type { APIRequestContext } from '@playwright/test';

import { png } from '../../src/lib/server/images/pixels.fixture.test.ts';
import { expect, mint, rpc, test } from './harness.ts';

test.skip(({ isMobile }) => isMobile, 'the protocol is the same whatever the screen');

async function health(request: APIRequestContext): Promise<number> {
	const started = performance.now();
	expect((await request.get('/api/health')).ok()).toBe(true);
	return performance.now() - started;
}

test('a runaway query leaves every other request answering at idle speed', async ({
	context,
	account
}) => {
	void account;
	const token = await mint(context.request);
	await rpc(context.request, token, 'create_base', { name: 'Gym' });
	const idle = Math.max(
		await health(context.request),
		await health(context.request),
		await health(context.request)
	);

	const runaway = rpc(context.request, token, 'query', {
		base: 'Gym',
		sql: 'with recursive c(x) as (select 1 union all select x + 1 from c) select count(*) from c'
	});
	await new Promise((resolve) => setTimeout(resolve, 200));
	const during = await health(context.request);

	expect(await runaway).toMatchObject({
		isError: true,
		content: [{ text: expect.stringMatching(/^the query ran past 500 ms/u) }]
	});
	expect(during, `idle took ${Math.round(idle)} ms`).toBeLessThan(idle + 150);
});

// Larger than a photo is kept.
const PHOTO = png(3000, 1500, () => [200, 40, 40]);

test('a tool uploads a photo it holds, writes it in a row and looks at it again', async ({
	page,
	context,
	request,
	account
}) => {
	void account;
	const token = await mint(context.request);
	const call = (name: string, args: Record<string, unknown>) =>
		rpc(context.request, token, name, args);
	await call('create_base', { name: 'Meals' });
	await call('create_table', {
		name: 'Dishes',
		fields: [
			{ name: 'Dish', type: 'text' },
			{ name: 'Photo', type: 'image' }
		]
	});

	const given = await call('add_photo', { type: 'image/png', size: PHOTO.length });
	const { upload_url } = JSON.parse(given.content[0].text) as { upload_url: string };
	const put = () =>
		request.put(upload_url, { headers: { 'content-type': 'image/png' }, data: PHOTO });
	const stored = await put();
	expect(stored.status()).toBe(200);
	const { id, w, h } = (await stored.json()) as { id: string; w: number; h: number };
	expect([w, h]).toEqual([2048, 1024]);
	expect((await put()).status(), 'the address takes one file').toBe(410);

	const added = await call('add_rows', { table: 'Dishes', rows: [{ Dish: 'Ramen', Photo: id }] });
	const shown = await call('get_photo', { table: 'Dishes', row: 'Ramen', field: 'Photo' });

	const image = shown.content[1] as unknown as { mimeType: string; data: string };
	expect(image.mimeType).toBe('image/png');
	const bytes = Buffer.from(image.data, 'base64');
	expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([2048, 1024]);

	const { url } = JSON.parse(added.content[0].text) as { url: string };
	await page.goto(url);
	await expect(page.locator('img[src^="blob:"]').first()).toBeVisible();
});

test.describe('far from the server', () => {
	// 14 hours ahead of UTC.
	test.use({ timezoneId: 'Pacific/Kiritimati' });

	test('a tool reads today on the clock of the person, as their app last sent it', async ({
		page,
		context,
		account
	}) => {
		void account;
		const token = await mint(context.request);
		const synced = page.waitForRequest((request) => 'x-time-zone' in request.headers());
		await page.goto('/app');
		await (await (await synced).response())?.finished();

		const listed = await rpc(context.request, token, 'list_bases', {});
		const theirs = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Kiritimati' });
		expect(JSON.parse(listed.content[0].text)).toMatchObject({
			today: theirs.format(new Date())
		});
	});
});

/** Forwards to the server with the token, which the conformance suite has no option to send. */
async function proxy(base: string, token: string): Promise<{ url: string; server: Server }> {
	const server = createServer(async (incoming, outgoing) => {
		const chunks: Buffer[] = [];
		for await (const chunk of incoming) chunks.push(chunk as Buffer);
		const headers = new Headers();
		for (const [key, value] of Object.entries(incoming.headers)) {
			if (typeof value === 'string' && key !== 'host' && key !== 'content-length') {
				headers.set(key, value);
			}
		}
		headers.set('authorization', `Bearer ${token}`);
		const answer = await fetch(new URL(incoming.url ?? '/', base), {
			method: incoming.method,
			headers,
			body: ['GET', 'HEAD'].includes(incoming.method ?? 'GET') ? undefined : Buffer.concat(chunks)
		});
		outgoing.writeHead(answer.status, Object.fromEntries(answer.headers));
		if (answer.body !== null) {
			for await (const chunk of answer.body) outgoing.write(chunk);
		}
		outgoing.end();
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}

async function run(
	command: string,
	args: string[],
	env: Record<string, string> = {}
): Promise<{ code: number | null; output: string }> {
	const child = spawn(join(import.meta.dirname, 'node_modules/.bin', command), args, {
		env: { ...process.env, ...env }
	});
	let output = '';
	child.stdout.on('data', (chunk) => (output += String(chunk)));
	child.stderr.on('data', (chunk) => (output += String(chunk)));
	const [code] = (await once(child, 'exit')) as [number | null];
	return { code, output };
}

for (const revision of ['2026-07-28', '2025-11-25']) {
	test(`passes the ${revision} conformance requirements, each exception listed`, async ({
		context,
		account,
		baseURL
	}) => {
		void account;
		test.setTimeout(180_000);
		const { url, server } = await proxy(baseURL ?? '', await mint(context.request));
		try {
			const { code, output } = await run('conformance', [
				'server',
				'--url',
				`${url}/api/mcp`,
				'--requirements',
				revision,
				'--expected-failures',
				join(import.meta.dirname, `mcp-baseline-${revision}.yml`),
				'--output-dir',
				test.info().outputPath('conformance')
			]);
			expect(code, output.slice(-4000)).toBe(0);
		} finally {
			server.close();
		}
	});
}

test('lists tools Inspector finds portable to every client', async ({
	context,
	account,
	baseURL
}) => {
	void account;
	const home = test.info().outputPath('home');
	mkdirSync(home, { recursive: true });
	const token = await mint(context.request);

	for (const era of ['modern', 'auto']) {
		const { code, output } = await run(
			'inspector',
			[
				'--cli',
				'--transport',
				'http',
				'--header',
				`Authorization: Bearer ${token}`,
				'--method',
				'tools/list',
				'--strict',
				'--protocol-era',
				era,
				`${baseURL}/api/mcp`
			],
			{ HOME: home }
		);
		expect(code, output.slice(-4000)).toBe(0);
		expect(output, era).toContain('"name": "update_view"');
		expect(output, era).not.toMatch(/warnings? across|errors? across/u);
	}
});
