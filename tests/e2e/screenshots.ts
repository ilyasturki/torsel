import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium, devices } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';

import { account, seed } from '../../scripts/sample.ts';
import { findUserByEmail, issueToken } from '../../src/lib/server/auth/accounts.ts';
import { issueLinkToken } from '../../src/lib/server/auth/email-tokens.ts';
import { createDatabase } from '../../src/lib/server/db/client.ts';

// Remakes docs/screenshots/: `bun run build:server && node tests/e2e/screenshots.ts`.
const root = join(import.meta.dirname, '../..');
const out = join(root, 'docs/screenshots');
const work = mkdtempSync(join(tmpdir(), 'torsel-shots-'));
const database = join(work, 'torsel.db');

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
	encoding: 'utf8'
});
if (created.status !== 0) throw new Error(created.stderr);

const server = spawn('node', ['build/server/index.js'], { cwd: root, env, stdio: 'ignore' });
const browser = await chromium.launch();

try {
	await ready();
	await seed(origin, (label) =>
		withDatabase((db, id) => issueToken(db, id, label, 'device').token)
	);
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

function withDatabase(
	issue: (db: ReturnType<typeof createDatabase>, id: string) => string
): string {
	const db = createDatabase(database);
	try {
		return issue(db, findUserByEmail(db, account.email)!.id);
	} finally {
		db.$client.close();
	}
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
	const response = await context.request.post('/api/auth/verify-link', {
		data: { token: withDatabase((db, id) => issueLinkToken(db, id)) }
	});
	if (!response.ok()) throw new Error(`sign-in answered ${response.status()}`);
	return context;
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
	await page.getByRole('tab').last().click();
	await shoot(page, `chart-${scheme}`);
	await open('Expenses');
	await page.getByRole('button', { name: /^Ask/ }).first().click();
	await page.getByTestId('thread-title').click();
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
		await small.getByRole('banner').getByRole('button', { name: 'More' }).click();
		await small.getByRole('dialog').getByRole('button', { name: view, exact: true }).click();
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
	await small.getByRole('button', { name: 'Ask', exact: true }).click();
	await small.getByTestId('thread-title').click();
	await small.getByText('Claude', { exact: false }).first().click();
	await small.setViewportSize({ width: 390, height: 340 });
	await shoot(small, `claude-narrow-${scheme}`);
	await small.setViewportSize({ width: 390, height: 780 });
	await visit('Workouts', 'Form');
	await shoot(small, `phone-${scheme}`);
	await phone.close();
}
