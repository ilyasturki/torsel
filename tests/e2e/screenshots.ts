import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium, devices } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';

// Remakes docs/screenshots/: `bun run build:server && node tests/e2e/screenshots.ts`.
const root = join(import.meta.dirname, '../..');
const out = join(root, 'docs/screenshots');
const work = mkdtempSync(join(tmpdir(), 'torsel-shots-'));
const database = join(work, 'torsel.db');
const account = { email: 'sam@example.com', password: 'sample-scene-not-secret' };

const port = await new Promise<number>((resolve) => {
	const probe = createServer();
	probe.listen(0, '127.0.0.1', () => {
		const { port } = probe.address() as { port: number };
		probe.close(() => resolve(port));
	});
});
const origin = `http://127.0.0.1:${port}`;
// Blank, not absent: `.env` only fills what the environment leaves unset.
const env = {
	...process.env,
	DATABASE_PATH: database,
	ORIGIN: origin,
	HOST: '127.0.0.1',
	PORT: String(port),
	// Any key shows the assistant; nothing answers at that address, and no capture asks it anything.
	ANTHROPIC_API_KEY: 'none',
	ANTHROPIC_BASE_URL: 'http://127.0.0.1:9',
	BREVO_API_KEY: '',
	GOOGLE_CLIENT_ID: '',
	TORSEL_PUBLIC_SIGNUP: ''
};

const created = spawnSync('node', ['scripts/account.ts', 'create', account.email], {
	cwd: root,
	env,
	input: account.password,
	encoding: 'utf8'
});
if (created.status !== 0) throw new Error(created.stderr);

const server = spawn('node', ['build/server/index.js'], { cwd: root, env, stdio: 'ignore' });
const browser = await chromium.launch();

try {
	await ready();
	const admin = await signedIn({});
	await seed(admin);
	await admin.close();
	mkdirSync(out, { recursive: true });
	for (const scheme of ['light', 'dark'] as const) await capture(scheme);
} finally {
	await browser.close();
	server.kill();
	rmSync(work, { recursive: true, force: true });
}

async function ready(): Promise<void> {
	for (let attempt = 0; attempt < 300; attempt += 1) {
		try {
			if ((await fetch(`${origin}/api/health`)).ok) return;
		} catch {
			// not listening yet
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error('the server did not answer: run `bun run build:server` first');
}

async function signedIn(
	options: Parameters<typeof browser.newContext>[0]
): Promise<BrowserContext> {
	const context = await browser.newContext({
		baseURL: origin,
		locale: 'en-US',
		reducedMotion: 'reduce',
		...options
	});
	const response = await context.request.post('/api/auth/login', {
		data: { ...account, client: 'web' }
	});
	if (response.status() !== 204) throw new Error(`sign-in answered ${response.status()}`);
	return context;
}

async function connect(context: BrowserContext, label: string) {
	const minted = await context.request.post('/api/auth/tokens', { data: { label } });
	const { token } = (await minted.json()) as { token: string };
	return async (name: string, args: Record<string, unknown>): Promise<void> => {
		const answer = await context.request.post('/api/mcp', {
			headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
			data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }
		});
		const body = await answer.text();
		const json = body.startsWith('{') ? body : (/^data: (.*)$/mu.exec(body)?.[1] ?? '');
		const { result } = JSON.parse(json) as {
			result?: { isError?: boolean; content: { text: string }[] };
		};
		if (!result || result.isError) throw new Error(`${name}: ${result?.content[0]?.text ?? body}`);
	};
}

function daysAgo(days: number): string {
	const date = new Date();
	date.setDate(date.getDate() - days);
	return date.toLocaleDateString('sv');
}

async function seed(context: BrowserContext): Promise<void> {
	const call = await connect(context, 'Sample data');

	await call('create_table', {
		name: 'Workouts',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Exercise', type: 'choice', choices: ['Squat', 'Bench press', 'Deadlift'] },
			{ name: 'Weight', type: 'number', unit: 'kg' },
			{ name: 'Reps', type: 'number' }
		]
	});
	const lifts: [string, number][] = [
		['Deadlift', 120],
		['Bench press', 70],
		['Squat', 100]
	];
	await call('add_rows', {
		table: 'Workouts',
		rows: [18, 16, 14, 11, 9, 7, 4, 2].flatMap((days, session) => {
			const [exercise, start] = lifts[session % 3]!;
			return [8, 7, 6].map((reps) => ({
				Date: daysAgo(days),
				Exercise: exercise,
				Weight: start + 2.5 * Math.floor(session / 3),
				Reps: reps
			}));
		})
	});
	await call('update_view', {
		table: 'Workouts',
		view: 'Entry',
		config: { match: ['Exercise'] }
	});

	await call('create_table', {
		name: 'Body weight',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Weight', type: 'number', unit: 'kg', decimals: 1 }
		]
	});
	await call('add_rows', {
		table: 'Body weight',
		rows: Array.from({ length: 70 }, (_, index) => ({
			Date: daysAgo(69 - index),
			Weight: Number(
				(78.6 - index * 0.066 + Math.sin(index * 1.7) * 0.35 - (index === 69 ? 0.6 : 0)).toFixed(1)
			)
		}))
	});
	await call('create_view', {
		table: 'Body weight',
		name: 'Trend',
		type: 'chart',
		config: {
			kind: 'line',
			x: 'Date',
			bucket: 'day',
			agg: 'avg',
			y: 'Weight',
			rolling: 7,
			goal: 73
		}
	});

	await call('create_table', {
		name: 'Expenses',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'What', type: 'text' },
			{
				name: 'Category',
				type: 'choice',
				choices: ['Groceries', 'Eating out', 'Transport', 'Home']
			},
			{ name: 'Amount', type: 'currency', currency: 'EUR' }
		]
	});
	const spent: [number, string, string, number][] = [
		[21, 'Weekly shop', 'Groceries', 64.3],
		[20, 'Train to Lyon', 'Transport', 48],
		[19, 'Ramen', 'Eating out', 16.5],
		[17, 'Light bulbs', 'Home', 11.9],
		[15, 'Weekly shop', 'Groceries', 57.85],
		[13, 'Metro pass', 'Transport', 86.4],
		[12, 'Pizza with Alex', 'Eating out', 29],
		[10, 'Coffee beans', 'Groceries', 13.5],
		[8, 'Weekly shop', 'Groceries', 72.1],
		[6, 'Shelf brackets', 'Home', 23.4],
		[5, 'Lunch at the market', 'Eating out', 14],
		[3, 'Bike repair', 'Transport', 35],
		[2, 'Bakery', 'Groceries', 7.2]
	];
	await call('add_rows', {
		table: 'Expenses',
		rows: spent.map(([days, What, Category, Amount]) => ({
			Date: daysAgo(days),
			What,
			Category,
			Amount
		}))
	});
	await call('update_view', {
		table: 'Expenses',
		view: 'Grid',
		config: { totals: { Amount: 'sum' }, sort: [{ field: 'Date', dir: 'desc' }] }
	});

	await call('create_table', {
		name: 'Books',
		fields: [
			{ name: 'Title', type: 'text' },
			{ name: 'Finished', type: 'date' },
			{ name: 'Rating', type: 'rating' }
		]
	});
	await call('add_rows', {
		table: 'Books',
		rows: [
			{ Title: 'The Left Hand of Darkness', Finished: daysAgo(40), Rating: 5 },
			{ Title: 'Piranesi', Finished: daysAgo(17), Rating: 4 },
			{ Title: 'A Month in the Country', Finished: daysAgo(4), Rating: 4 }
		]
	});

	await call('create_table', {
		name: 'Runs',
		fields: [
			{ name: 'Date', type: 'date' },
			{ name: 'Distance', type: 'number', unit: 'km', decimals: 1 }
		]
	});
	await call('add_rows', {
		table: 'Runs',
		rows: [33, 29, 26, 22, 19, 15, 12, 8, 5, 1].map((days, index) => ({
			Date: daysAgo(days),
			Distance: 4 + index * 0.4 + (index % 3) * 0.6
		}))
	});

	const claude = await connect(context, 'Claude');
	await claude('add_rows', {
		table: 'Expenses',
		rows: [
			{ Date: daysAgo(1), What: 'Dinner at Lina’s', Category: 'Eating out', Amount: 42 },
			{ Date: daysAgo(0), What: 'Tram tickets', Category: 'Transport', Amount: 8.6 }
		]
	});
	await claude('create_view', {
		table: 'Expenses',
		name: 'By category',
		type: 'chart',
		config: { kind: 'bar', x: 'Category', agg: 'sum', y: 'Amount' }
	});
}

async function shoot(page: Page, name: string): Promise<void> {
	await page.mouse.move(0, 0);
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(800);
	const png = await page.screenshot();
	// Chromium's own encoder: a third of the PNG, with no image tool to install.
	const webp = await page.evaluate(
		async (source) => {
			const image = new Image();
			image.src = source;
			await image.decode();
			const canvas = document.createElement('canvas');
			canvas.width = image.width;
			canvas.height = image.height;
			canvas.getContext('2d')!.drawImage(image, 0, 0);
			return canvas.toDataURL('image/webp', 0.9).split(',')[1]!;
		},
		`data:image/png;base64,${png.toString('base64')}`
	);
	writeFileSync(join(out, `${name}.webp`), Buffer.from(webp, 'base64'));
}

async function capture(scheme: 'light' | 'dark'): Promise<void> {
	const desktop = await signedIn({
		colorScheme: scheme,
		viewport: { width: 1100, height: 680 },
		deviceScaleFactor: 2
	});
	const page = await desktop.newPage();
	const strip = page.getByRole('group', { name: 'Views' });
	const open = async (table: string): Promise<void> => {
		await page.goto('/app');
		await page.getByRole('link', { name: table }).first().click();
	};

	await page.goto('/app');
	await page.getByText('Expenses').first().waitFor();
	await page.setViewportSize({ width: 1100, height: 500 });
	await shoot(page, `home-${scheme}`);
	await page.setViewportSize({ width: 1100, height: 680 });
	await open('Expenses');
	await shoot(page, `table-${scheme}`);
	await open('Body weight');
	await strip.getByRole('link', { name: 'Trend' }).click();
	await shoot(page, `chart-${scheme}`);
	await open('Expenses');
	await page.getByRole('button', { name: /^Ask/ }).first().click();
	await page.getByRole('button', { name: 'History' }).click();
	await page.getByText('Claude', { exact: false }).first().click();
	await shoot(page, `claude-${scheme}`);
	await desktop.close();

	const phone = await signedIn({
		...devices['Pixel 5'],
		colorScheme: scheme,
		viewport: { width: 390, height: 600 },
		deviceScaleFactor: 2
	});
	const small = await phone.newPage();
	const visit = async (table: string, view?: string): Promise<void> => {
		await small.goto('/app');
		await small.getByRole('link', { name: table }).first().click();
		if (view === undefined) return;
		await small.locator('[data-view-menu]').click();
		await small.getByRole('menuitem', { name: view }).click();
	};

	await small.setViewportSize({ width: 390, height: 440 });
	await small.goto('/app');
	await small.getByText('Expenses').first().waitFor();
	await shoot(small, `home-narrow-${scheme}`);
	await small.setViewportSize({ width: 390, height: 600 });
	await visit('Expenses');
	await shoot(small, `table-narrow-${scheme}`);
	await visit('Body weight', 'Trend');
	await shoot(small, `chart-narrow-${scheme}`);
	await visit('Expenses');
	await small.getByRole('banner').getByRole('button', { name: 'More' }).click();
	await small.getByRole('dialog').getByRole('button', { name: 'Ask' }).click();
	await small.getByRole('button', { name: 'History' }).click();
	await small.getByText('Claude', { exact: false }).first().click();
	await small.setViewportSize({ width: 390, height: 340 });
	await shoot(small, `claude-narrow-${scheme}`);
	await small.setViewportSize({ width: 390, height: 780 });
	await visit('Workouts', 'Entry');
	await shoot(small, `phone-${scheme}`);
	await phone.close();
}
