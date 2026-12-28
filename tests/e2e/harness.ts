import type { UmamiHit } from './fake-umami.ts';
import names from '../../src/lib/i18n/names.ts';
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { randomInt, randomUUID } from 'node:crypto';
import { openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

import type { APIRequestContext, BrowserContext, Locator, Page } from '@playwright/test';
import { test as base, expect } from '@playwright/test';

import { PATH, SOURCE } from '../../src/lib/core/access.ts';
import {
	createBase,
	createTable,
	defaultViews,
	insertRows,
	updateRecord
} from '../../src/lib/core/actions.ts';
import { Hlc } from '../../src/lib/core/clock.ts';
import { isId } from '../../src/lib/core/ids.ts';
import type { Change, Rec } from '../../src/lib/core/model.ts';
import { MAX_PUSH } from '../../src/lib/core/protocol.ts';
import { slugify } from '../../src/lib/core/slug.ts';
import { Workspace } from '../../src/lib/core/workspace.ts';
import { findUserByEmail, issueToken } from '../../src/lib/server/auth/accounts.ts';
import { issueLinkToken } from '../../src/lib/server/auth/email-tokens.ts';
import { SESSION_COOKIE } from '../../src/lib/server/auth/session.ts';
import { createDatabase } from '../../src/lib/server/db/client.ts';
import type { Database } from '../../src/lib/server/db/client.ts';
import { loadWorkspace, writeChanges } from '../../src/lib/server/db/records.ts';
import type { FakeStep, FakeSuggestion, FakeTitle } from './fake-anthropic.ts';

export type Account = { email: string };

export const ROOT = join(import.meta.dirname, '../..');

// Node drops a connection idle for 5s and a loaded machine can reuse it just then; maxRetries only retries that ECONNRESET.
export const RETRY_RESET = { maxRetries: 3 };

export function newAccount(
	database: string = base.info().project.metadata.database,
	fresh = false
): Account {
	const account = { email: freshEmail() };
	const created = spawnSync('node', ['scripts/account.ts', 'create', account.email], {
		cwd: ROOT,
		env: { ...process.env, DATABASE_PATH: database },
		encoding: 'utf8'
	});
	if (created.status !== 0) {
		throw new Error(`could not create an account: ${created.stderr}`);
	}
	if (!fresh) {
		// Last week's: a new one is sent the examples.
		const db = new DatabaseSync(database, { timeout: 10_000 });
		db.prepare('update users set created_at = ? where email = ?').run(
			Date.now() - 7 * 24 * 60 * 60 * 1000,
			account.email
		);
		db.close();
	}
	return account;
}

export function freePort(): Promise<number> {
	return new Promise((resolve) => {
		const probe = createServer();
		probe.listen(0, '127.0.0.1', () => {
			const { port } = probe.address() as { port: number };
			probe.close(() => resolve(port));
		});
	});
}

/** A spec's own server from a build, on a database it keeps across restarts. The spec kills it. */
export async function serveBuild(
	build: string,
	port: number,
	env: Record<string, string>,
	log?: string
): Promise<ChildProcess> {
	const output = log === undefined ? 'ignore' : openSync(log, 'a');
	const server = spawn('node', [join(build, 'index.js')], {
		cwd: ROOT,
		env: {
			...process.env,
			HOST: '127.0.0.1',
			PORT: String(port),
			ANTHROPIC_API_KEY: '',
			BREVO_API_KEY: '',
			MIGRATIONS_DIR: '',
			...env
		},
		stdio: ['ignore', output, output]
	});
	await expect
		.poll(() =>
			fetch(`http://127.0.0.1:${port}/api/health`).then(
				(response) => response.ok,
				() => false
			)
		)
		.toBe(true);
	return server;
}

/** Runs what ends in the app reloading itself, and waits for that reload: a navigation begun meanwhile can hang. */
export async function untilReloaded(page: Page, act: () => Promise<void>): Promise<void> {
	const reloaded = page.waitForEvent('load');
	await act();
	await reloaded;
}

/** A token the account's mailbox or its administrator would hand out, straight from the database. */
function issued(
	{ email }: Account,
	issue: (db: Database, userId: string) => string,
	database: string = base.info().project.metadata.database
): string {
	const db = createDatabase(database);
	try {
		return issue(db, findUserByEmail(db, email)!.id);
	} finally {
		db.$client.close();
	}
}

/** A sign-in link as mails carried one before they held the code alone: those sent still work. */
export function sentLink(account: Account, to?: string, origin = '', database?: string): string {
	const token = issued(account, (db, id) => issueLinkToken(db, id), database);
	const query = new URLSearchParams({ token, ...(to !== undefined && { to }) });
	return `${origin}/app/login/link?${query}`;
}

/** `context.request` shares its cookies with the context's pages. */
export async function signIn(
	context: BrowserContext,
	account: Account,
	origin = '',
	database?: string
): Promise<void> {
	const token = issued(account, (db, id) => issueLinkToken(db, id), database);
	// A link never replaces the session of another account.
	await context.clearCookies({
		name: SESSION_COOKIE,
		domain: origin === '' ? undefined : new URL(origin).hostname
	});
	const response = await context.request.post(`${origin}/api/auth/verify-link`, {
		...RETRY_RESET,
		data: { token }
	});
	expect(response.status(), 'sign-in through the API').toBe(200);
}

export function newAddress(): string {
	return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
}

export function freshEmail(): string {
	return `${randomUUID()}@e2e.test`;
}

/** Asks the open sign-in sheet for a code, and reads it off the mail that request sent. */
export async function askCode(
	page: Page,
	email: string,
	log: string = base.info().project.metadata.log
): Promise<string> {
	const before = mails(email, log).length;
	await page.getByLabel('Email').fill(email);
	await page.getByRole('button', { name: 'Email me a code' }).click();
	await expect
		.poll(() => mails(email, log).length, 'the server logs the mail')
		.toBeGreaterThan(before);
	return mails(email, log)
		.at(-1)!
		.match(/\(code: (\d{6})\)/u)![1];
}

export const codeBox = (page: Page): Locator => page.getByRole('textbox', { name: 'Digit 1 of 6' });

export async function codeSignIn(page: Page, { email }: Account, log?: string): Promise<void> {
	const code = await askCode(page, email, log);
	await codeBox(page).fill(code);
	await expect(page.getByRole('dialog', { name: 'Your code' })).toHaveCount(0);
}

export const onPhone = (): boolean => base.info().project.name === 'phone';

/** A value a table shows: a grid cell from `sm` up, a word of the list's line on a phone. */
export const cell = (page: Page, name: string | RegExp): Locator =>
	onPhone()
		? page.locator('[data-row]').getByText(name, { exact: true })
		: page.getByRole('gridcell', { name, exact: true });

/** The controls that open a row's sheet: the grid's gutter button, or a phone's line itself. */
export const openRowButtons = (page: Page, name = 'Open row'): Locator =>
	onPhone()
		? page.locator('[data-row]').getByRole('button')
		: page.getByRole('button', { name, exact: true });

/** The grid's head column; a phone has it on an opened row, and on an empty table. */
export async function openAddField(page: Page): Promise<void> {
	const name = /^(Add a field|Ajouter un champ)$/u;
	if (!onPhone()) {
		await page.locator('thead').getByRole('button', { name }).click();
		return;
	}
	const column = page.getByRole('dialog').getByRole('button', { name: /^(Column|Colonne)$/u });
	const empty = page.getByRole('main').getByRole('button', { name });
	await expect(empty.or(page.locator('[data-row]').first())).toBeVisible();
	if (await empty.isVisible()) return empty.click();
	await page.locator('[data-row]').getByRole('button').first().click();
	await column.click();
}

/** Where a new column is named: in its header, or on a phone in its window. */
export const columnNameBox = (page: Page): Locator =>
	page.getByRole('textbox', { name: onPhone() ? 'Field name' : 'Column name' });

/** Names one more column: the phone's window stays open for it, a computer asks again. */
export async function nameColumn(page: Page, name: string): Promise<void> {
	if (!onPhone()) await page.locator('thead').getByRole('button', { name: 'Add a field' }).click();
	await columnNameBox(page).fill(name);
	await columnNameBox(page).press('Enter');
}

/** For what only the grid does: a phone lists rows and edits them in their sheet. */
export function gridOnly(): void {
	base.skip(onPhone(), 'a phone lists rows: the grid is a desk’s');
}

// What a column's menu keeps under its "More".
const UNDER_MORE =
	/^(Insert |Duplicate|Fill empty|Find and replace|Edit formula|Modifier la formule)/u;

export async function openMore(page: Page): Promise<void> {
	await page
		.getByRole('menuitem', { name: /^(More|Plus)$/u })
		.or(
			// The row sheet under a phone's column menu has its own "…", a menu trigger.
			page
				.getByRole('dialog')
				.getByRole('button', { name: /^(More|Plus)$/u })
				.and(page.locator(':not([aria-haspopup])'))
		)
		.click();
}

/** Picks from the table's "…": an anchored menu from `sm` up, a sheet on a phone. */
export async function tableMenu(page: Page, item: string | RegExp): Promise<void> {
	await page
		.getByRole('banner')
		.getByRole('button', { name: /^(More|Plus)$/u })
		.click();
	await page
		.getByRole('menuitem', { name: item })
		.or(page.getByRole('dialog').getByRole('button', { name: item }))
		.click();
}

export async function deleteTable(page: Page): Promise<void> {
	await tableMenu(page, 'Delete table');
	await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
}

/** « Torsel in your apps », or the token sheet where no AI app can reach the server. */
export async function openApps(page: Page): Promise<Locator> {
	await page
		.getByRole('main')
		.getByRole('button', { name: /^(Connect|Connecter|Manage|Gérer)$/u })
		.click();
	const sheet = page.getByRole('dialog', {
		name: /^(Torsel in your apps|Torsel dans tes applis|Access tokens|Jetons d’accès)$/u
	});
	await expect(sheet).toBeVisible();
	return sheet;
}

/** Its tab for command lines, tokens and apps with no tab of their own. */
export async function openAgents(page: Page): Promise<Locator> {
	const sheet = await openApps(page);
	const other = sheet.getByRole('button', { name: /^(Other|Autre)$/u });
	// A server no AI app can reach shows this tab alone, without its name.
	await expect(
		other.or(sheet.getByRole('heading', { name: /^(Access tokens|Jetons d’accès)$/u }))
	).toBeVisible();
	if (await other.isVisible()) await other.click();
	return sheet;
}

export const SETTINGS_TITLE = /^(Account|This device’s) settings$/u;

/** From the home: the gear to the settings. */
export async function openSettings(page: Page): Promise<void> {
	await expect(page).toHaveURL(/\/app$/u);
	await page.getByRole('banner').getByRole('link', { name: 'Settings' }).click();
	await expect(page.getByRole('heading', { name: SETTINGS_TITLE })).toBeVisible();
}

const SCREENS: Record<string, string> = { Grid: 'Rows', Entry: 'Form', List: 'Cards' };

/** What the screen calls a view: a default name stored as "Grid" reads "Rows". */
export const onScreen = (name: string): string =>
	name.replace(/^(Grid|Entry|List)(?=$| \d+$)/u, (stored) => SCREENS[stored]);

/** The displays beside the table's name, by name; there are none under two. */
export function screens(page: Page, name?: string): Locator {
	const tabs = page.getByRole('tablist', { name: /^(Displays|Affichages)$/u }).getByRole('tab');
	return name === undefined
		? tabs
		: tabs.filter({ hasText: new RegExp(`^\\s*${onScreen(name)}\\s*$`, 'u') });
}

/** A phone opens a table on its form: goes on to its rows. */
export async function showRows(page: Page): Promise<void> {
	if (base.info().project.name !== 'phone') return;
	await page.getByRole('link', { name: /^All rows/u }).click();
	await expect(
		page.getByRole('banner').getByRole('button', { name: 'Filter and sort' })
	).toBeVisible();
}

/** Opens a view of the table on screen, from the header. */
export async function switchView(page: Page, name: string): Promise<void> {
	await screens(page, name).click();
}

export async function expectView(page: Page, name: string): Promise<void> {
	await expect(screens(page, name)).toHaveAttribute('aria-selected', 'true');
}

export async function expectViewListed(page: Page, name: string, count = 1): Promise<void> {
	await expect(screens(page, name)).toHaveCount(count);
}

/** The displays of the table on screen, in the order the header lists them. */
export async function expectViews(page: Page, names: string[]): Promise<void> {
	await expect(screens(page)).toHaveText(names.map(onScreen));
}

/** Adds a display of a type from the table's "…". */
export async function newView(
	page: Page,
	type: 'Grid' | 'Entry' | 'List' | 'Chart'
): Promise<void> {
	await tableMenu(page, 'New display');
	await page
		.getByRole('menuitem', { name: onScreen(type), exact: true })
		.or(page.getByRole('dialog').getByRole('button', { name: onScreen(type), exact: true }))
		.click();
}

export async function chartSettings(page: Page, name = 'Chart settings'): Promise<void> {
	await page.getByRole('button', { name }).click();
}

/** The title of a table just made, where its name is typed. */
export const newTableName = (page: Page): Locator =>
	page.getByRole('textbox', { name: /^(Table name|Nom de la table)$/u });

/** Names the table "New table" opened, then leaves the field it offers to add. */
export async function nameTable(page: Page, name = 'Table 1'): Promise<void> {
	const field = newTableName(page);
	await expect(field).toBeFocused();
	await field.fill(name);
	await field.press('Enter');
	await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** The "+" beside the grid's blank line, which opens a new row's dialog. */
export const newRowButton = (page: Page, name = 'New row'): Locator =>
	onPhone()
		? page.getByRole('button', { name: /^(Add|Ajouter)$/u })
		: page.getByRole('rowheader').getByRole('button', { name, exact: true });

/** The columns a table has: grid headers, or on a phone the names on an opened row. */
export async function expectColumns(page: Page, has: string[], not: string[] = []): Promise<void> {
	const opened = page.getByRole('button', { name: /^(Options for|Options du champ) /u });
	if (onPhone() && !(await opened.first().isVisible())) {
		await closeSheets(page);
		const row = page.locator('[data-row]').getByRole('button').first();
		const name = /^(New row|Nouvelle ligne)$/u;
		const form = page.getByRole('group', { name }).or(page.getByRole('dialog', { name }));
		const empty = page.getByText(/^(This table is empty\.|Cette table est vide\.)$/u);
		await expect(row.or(form).or(empty).first()).toBeVisible();
		if (await row.isVisible()) await row.click();
		else {
			// An empty table has no row to open: what adds its first one names its columns.
			const fromRows = !(await form.isVisible());
			if (fromRows) await newRowButton(page).click();
			await expect(form).toBeVisible();
			for (const column of has)
				await expect(form.getByText(column, { exact: true }).first()).toBeVisible();
			for (const column of not)
				await expect(form.getByText(column, { exact: true })).toHaveCount(0);
			await closeSheets(page);
			// Adding can lead to the Form tab: back to the rows, the first one.
			if (fromRows) await screens(page).first().click();
			return;
		}
	}
	const column = (name: string): Locator =>
		onPhone()
			? page.getByRole('button', {
					name: new RegExp(`^(Options for|Options du champ) ${name}$`, 'u')
				})
			: page.getByRole('columnheader', { name, exact: true });
	for (const name of has) await expect(column(name)).toBeVisible();
	for (const name of not) await expect(column(name)).toHaveCount(0);
	if (onPhone()) await closeSheets(page);
}

/** A phone's column menu opens from a row's sheet, which stays up behind what it opens. */
export async function closeSheets(page: Page): Promise<void> {
	const sheets = page.getByRole('dialog');
	await expect
		.poll(async () => {
			if ((await sheets.count()) > 0) await page.keyboard.press('Escape');
			return sheets.count();
		})
		.toBe(0);
}

/** A phone's rows show no sort mark: the panel behind "Filter and sort" lists it. */
export async function expectSorted(page: Page, column: string, sorted: boolean): Promise<void> {
	await closeSheets(page);
	await page.getByRole('banner').getByRole('button', { name: 'Filter and sort' }).click();
	const panel = page.getByRole('dialog', { name: 'Filter and sort' });
	await expect(panel).toBeVisible();
	await expect(panel.getByRole('button', { name: `Stop sorting by ${column}` })).toHaveCount(
		sorted ? 1 : 0
	);
	await closeSheets(page);
}

/** Where a new row is typed: its sheet, or on a phone the table's form when it has one. */
export const newRowFields = (page: Page): Locator =>
	page
		.getByRole('dialog', { name: 'New row' })
		.or(page.getByRole('group', { name: 'New row', exact: true }));

/** An item of an anchored menu from `sm` up, a sheet's button on a phone. */
export const menuItem = (page: Page, item: string): Locator =>
	page
		.getByRole('menuitem', { name: item, exact: true })
		.or(page.getByRole('dialog').getByRole('button', { name: item, exact: true }));

/** A column's menu: from its header, or on a phone from its name on an opened row. */
export async function openColumnMenu(page: Page, column: string): Promise<void> {
	if (onPhone()) {
		const named = column.replace(/^ƒ /u, '');
		const options = page.getByRole('button', {
			name: new RegExp(`^(Options for|Options du champ) ${named}$`, 'u')
		});
		if (!(await options.isVisible())) {
			await closeSheets(page);
			await page.locator('[data-row]').getByRole('button').first().click();
		}
		await options.click();
	} else {
		await page
			.getByRole('columnheader', { name: column, exact: true })
			.getByRole('button')
			.first()
			.click();
	}
}

/** Picks from a column's menu. */
export async function columnMenu(page: Page, column: string, item: string): Promise<void> {
	await openColumnMenu(page, column);
	if (!onPhone()) {
		const menu = page.getByRole('menu').first();
		const sort =
			item === 'Sort ascending'
				? menu.getByRole('menuitem', { name: /^(A to Z|Smallest|Oldest)$/u })
				: item === 'Sort descending'
					? menu.getByRole('menuitem', { name: /^(Z to A|Largest|Newest)$/u })
					: item === 'Clear sort'
						? menu.locator('[aria-current="true"]')
						: null;
		if (sort !== null) return sort.click();
		// The settings a type does not cover sit under the types.
		if (/^(Edit field|Modifier le champ)$/u.test(item)) {
			await page.getByRole('menuitem', { name: /^Type/u }).click();
		}
		if (item === 'Add to sort') await openMore(page);
	}
	if (UNDER_MORE.test(item)) await openMore(page);
	await menuItem(page, item).click();
}

/** Picks an option of the app's Select, found by its label. */
export async function pick(select: Locator, option: string | RegExp): Promise<void> {
	await select.click();
	await select
		.page()
		.getByRole('option', { name: option, exact: typeof option === 'string' })
		.click();
}

/** The Undo a change's toast offers, or the Redo an undo's toast offers. */
export const toastButton = (page: Page, name: 'Undo' | 'Redo'): Locator =>
	page.getByRole('status').getByRole('button', { name, exact: true });

/** Redo from the toast: pressed as soon as it shows, it counts as the Undo's double tap. */
export async function redoInToast(page: Page): Promise<void> {
	const redo = toastButton(page, 'Redo');
	await expect(redo).toBeVisible();
	await expect(async () => {
		if (await redo.isVisible()) await redo.click();
		await expect(redo).toBeHidden({ timeout: 1000 });
	}).toPass();
}

/** The header's list of tables, opened from the name it shows. */
export async function tableList(page: Page): Promise<Locator> {
	const list = page.getByRole('listbox', { name: 'Tables' });
	if (!(await list.isVisible())) {
		if (onPhone()) await closeSheets(page);
		await page.getByRole('banner').getByRole('heading').getByRole('button').click();
	}
	await expect(list).toBeVisible();
	return list;
}

/** A home with spaces is headed by their names: its own lines are the list there. */
async function homeLines(page: Page, name: string | RegExp): Promise<Locator | null> {
	const shared = typeof name === 'string' && name.includes(', Shared by');
	if (new URL(page.url()).pathname !== '/app' || shared) return null;
	// Until the spaces are in, the home still heads with the list of tables.
	const spaces = page.getByRole('banner').getByRole('tablist', { name: /^(Spaces|Espaces)$/u });
	await expect(spaces).toBeVisible();
	const title = page.getByTitle(name, { exact: true });
	return page.getByRole('main').locator('a[data-home-row]').filter({ has: title });
}

/** Goes to a table, or a proposed one, through the home's line or the header's list. */
export async function openTable(page: Page, name: string): Promise<void> {
	const line = await homeLines(page, name);
	await (line ?? listedTables(await tableList(page), name)).click();
	// A shared table's list entry names its owner after a comma; its heading does not.
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(name.replace(/, .*$/u, ''));
}

export async function dropFile(page: Page, name: string, text: string): Promise<void> {
	const transfer = await page.evaluateHandle(
		({ name, text }) => {
			const data = new DataTransfer();
			data.items.add(new File([text], name, { type: 'text/csv' }));
			return data;
		},
		{ name, text }
	);
	await page.dispatchEvent('main', 'dragover', { dataTransfer: transfer });
	await page.dispatchEvent('main', 'drop', { dataTransfer: transfer });
}

// A table of another space is listed with that space's name after its own.
const listedTables = (list: Locator, name: string): Locator =>
	list.getByRole('option', {
		name: new RegExp(`^${RegExp.escape(name)}(, (?!Shared)[^,]+)?$`, 'u')
	});

/** The home or the header's list holds `name` `count` times; the list closes again after. */
export async function expectListed(page: Page, name: string | RegExp, count = 1): Promise<void> {
	const lines = await homeLines(page, name);
	if (lines !== null) return expect(lines).toHaveCount(count);
	const list = await tableList(page);
	await expect(
		typeof name === 'string' ? listedTables(list, name) : list.getByRole('option', { name })
	).toHaveCount(count);
	await page.keyboard.press('Escape');
	await expect(list).toBeHidden();
}

export const allTables = (page: Page): Locator =>
	page.getByRole('banner').getByRole('link', { name: 'All tables' });

/** Out of any text field, which keeps Ctrl+Z for its own text. */
async function leaveField(page: Page): Promise<void> {
	await page.evaluate(() => {
		const active = document.activeElement;
		if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) active.blur();
	});
}

/** The keyboard is the only way back once the toast has gone: no button undoes. */
export async function undo(page: Page): Promise<void> {
	await leaveField(page);
	await page.keyboard.press('ControlOrMeta+z');
}

export async function redo(page: Page): Promise<void> {
	await leaveField(page);
	await page.keyboard.press('ControlOrMeta+Shift+z');
}

export type SignInMail = { link: string | null; code: string };

/** The mails the server logged instead of sending to this address, oldest first. */
const mails = (email: string, log: string = base.info().project.metadata.log): string[] =>
	readFileSync(log, 'utf8')
		.split('\n')
		.filter((text) => text.startsWith('[email]') && text.includes(` to ${email} `));

const lastMail = (email: string, log?: string): string | undefined => mails(email, log).at(-1);

const linkIn = (line: string | undefined): string | null =>
	line?.match(/\(link: (\S+)\)/u)?.[1] ?? null;

/** Where the last mail sent to an address leads. */
export async function mailedLink(email: string, log?: string): Promise<string> {
	await expect.poll(() => linkIn(lastMail(email, log)), 'the server logs the mail').not.toBeNull();
	return linkIn(lastMail(email, log)) ?? '';
}

export async function mailTo(email: string): Promise<SignInMail> {
	let found: SignInMail | undefined;
	await expect
		.poll(() => {
			const line = lastMail(email);
			const code = line?.match(/\(code: (\d{6})\)/u)?.[1];
			if (line === undefined || code === undefined) {
				return false;
			}
			found = { code, link: linkIn(line) };
			return true;
		}, 'the server logs the mail')
		.toBe(true);
	return found as SignInMail;
}

/** What a connector run does to a table: it fills `fields` from a source, read-only from then on. */
export function syncFromSource(account: Account, table: string, fields: string[]): void {
	const db = createDatabase(base.info().project.metadata.database);
	try {
		const { id } = db.$client
			.prepare('select id from users where email = ?')
			.get(account.email) as {
			id: string;
		};
		const ws = loadWorkspace(db, id);
		const found = ws
			.bases()
			.flatMap((owned) => ws.tables(owned.id))
			.find((candidate) => candidate.name === table);
		if (found === undefined) throw new Error(`no table ${table}`);
		const sourced = ws.fields(found.id).filter((field) => fields.includes(field.name));
		writeChanges(db, { user: id, path: 'connector' }, ws, [
			...updateRecord(ws, found.id, { [SOURCE]: { kind: 'e2e' } }),
			...sourced.flatMap((field) => updateRecord(ws, field.id, { [PATH]: field.name }))
		]);
	} finally {
		db.$client.close();
	}
}

export function expireEmailTokens(): void {
	const db = new DatabaseSync(base.info().project.metadata.database, { timeout: 30_000 });
	db.exec('update email_tokens set expires_at = 0');
	db.close();
}

/** Queues what the fake model answers; a prompt holding the returned key gets these steps. */
export async function script(
	request: APIRequestContext,
	steps: FakeStep[],
	title?: FakeTitle,
	suggest?: FakeSuggestion[]
): Promise<string> {
	const key = `script-${randomUUID()}`;
	const response = await request.post(`${process.env.TORSEL_TEST_FAKE ?? ''}/__script?key=${key}`, {
		data: { steps, title, suggest }
	});
	expect(response.ok()).toBe(true);
	return key;
}

/** A table's address, from ids or names: an id stays as is, a name is spelled as the app spells it. */
export function tablePath(table: string, view?: string): string {
	const segment = (part: string): string => (isId(part) ? part : slugify(part));
	return view === undefined
		? `/app/t/${segment(table)}`
		: `/app/t/${segment(table)}/${segment(view)}`;
}

export async function seed<T>(
	request: APIRequestContext,
	build: (ws: Workspace, commit: (changes: Change[]) => void) => T
): Promise<T> {
	const ws = new Workspace();
	const hlc = new Hlc('e2e');
	const push = new Map<string, Rec>();
	const result = build(ws, (changes) => {
		for (const change of changes) {
			const { rec } = ws.stamp(change, hlc.tick());
			push.set(rec.id, rec);
		}
	});
	const records = [...push.values()];
	for (let from = 0; from < records.length; from += MAX_PUSH) {
		const response = await request.post('/api/sync', {
			...RETRY_RESET,
			data: { watermark: 0, push: records.slice(from, from + MAX_PUSH) }
		});
		expect(response.ok(), 'seeding through /api/sync').toBe(true);
	}
	return result;
}

/** One table with one row, Squat at 100 kg, in a base named Gym; returns its path. */
export function seedLifts(request: APIRequestContext, { form = true } = {}): Promise<string> {
	return seed(request, (ws, commit) => {
		const base = createBase(ws, 'Gym');
		commit(base.changes);
		const lifts = createTable(
			ws,
			base.id,
			'Lifts',
			[
				{ name: 'Exercise', type: 'text' },
				{ name: 'Kg', type: 'number' }
			],
			() => defaultViews(names.en).filter((view) => form || view.type !== 'entry')
		);
		commit(lifts.changes);
		commit(
			insertRows(ws, lifts.id, [{ [lifts.fieldIds[0]]: 'Squat', [lifts.fieldIds[1]]: 100 }]).changes
		);
		return tablePath(lifts.id);
	});
}

export async function editCell(page: Page, from: string, to: string): Promise<void> {
	if (onPhone()) {
		await page.locator('[data-row]').filter({ hasText: from }).getByRole('button').click();
		const sheet = page.getByRole('dialog');
		await expect(sheet).toBeVisible();
		const boxes = await sheet.getByRole('textbox').all();
		const values = await Promise.all(boxes.map((box) => box.inputValue()));
		const box = boxes[values.indexOf(from)];
		await box.fill(to);
		await sheet.getByRole('button', { name: 'Close' }).click();
		await expect(sheet).toHaveCount(0);
	} else {
		await cell(page, from).dblclick();
		await page.getByRole('gridcell').getByRole('textbox').fill(to);
		await page.getByRole('gridcell').getByRole('textbox').press('Enter');
	}
	await expect(cell(page, to)).toBeVisible();
}

export const askButton = (page: Page): Locator => page.getByRole('button', { name: /^Ask/u });

/** Whether Ask is offered: in the header, or the bottom bar on a phone. */
export async function expectAsk(page: Page, offered: boolean): Promise<void> {
	await expect(askButton(page)).toHaveCount(offered ? 1 : 0);
}

/** Opens Ask, in the header or the bottom bar on a phone. */
export async function openAsk(page: Page, label = 'Ask'): Promise<void> {
	await page.getByRole('button', { name: new RegExp(`^${label}`, 'u') }).click();
}

export const askPanel = (page: Page): Locator => page.locator('aside[aria-label="Ask"]');

export async function newConversation(scope: Page | Locator): Promise<void> {
	await scope.getByTestId('thread-title').click();
	await scope.getByRole('button', { name: 'New conversation' }).click();
}

/** An action on a message or a listed conversation: a button under the pointer, a hold on a phone. */
export async function act(page: Page, held: Locator, button: Locator, item: string): Promise<void> {
	if (!onPhone()) return button.click();
	await held.dispatchEvent('contextmenu');
	await menuItem(page, item).click();
}

/** On the page of `seedLifts`: the assistant adds a Deadlift by itself, and the panel stays open. */
export async function askAddsDeadlift(page: Page, request: APIRequestContext): Promise<void> {
	const key = await script(request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_add',
					name: 'add_rows',
					input: { base: 'Gym', table: 'Lifts', rows: [{ Exercise: 'Deadlift', Kg: 140 }] }
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Logged.' }] }
	]);
	await openAsk(page);
	await page.getByPlaceholder('Ask, log, fix').fill(`${key} log a deadlift`);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(page.getByTestId('thread').getByText('Logged.')).toBeVisible();
	await expect(page.getByText('2 rows')).toBeVisible();
}

// What says nothing about the app: Vite's client, Chromium's own line for a 4xx the page
// asked for or a request a spec's `setOffline` cut, and SQLite's loader when a spec navigates
// while its wasm still downloads.
const IGNORED_CONSOLE = [
	/\[vite\]/u,
	/Failed to load resource: the server responded with a status of 4\d\d/u,
	/Failed to load resource: net::ERR_INTERNET_DISCONNECTED/u,
	/wasm streaming compile failed: .*(Response body loading was aborted|Failed to fetch)/u,
	/falling back to ArrayBuffer instantiation/u
];

export function watchErrors(page: Page, errors: string[]): void {
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('response', (response) => {
		if (response.status() >= 500) {
			errors.push(`${response.status()} ${response.url()}`);
		}
	});
	page.on('console', (message) => {
		const text = message.text();
		if (message.type() === 'error' && !IGNORED_CONSOLE.some((ignored) => ignored.test(text))) {
			errors.push(`console: ${text}`);
		}
	});
}

type Fixtures = {
	examples: boolean;
	account: Account;
	pageErrors: string[];
};

export const test = base.extend<Fixtures>({
	// The app's server has no header to spare a preflight, so it keys its limits on this one.
	userAgent: async ({ userAgent }, use, info) => {
		await use(info.project.name === 'app' ? `${userAgent} ${newAddress()}` : userAgent);
	},
	// Not on the app project: a cross-origin page would need its preflight to allow the header.
	// oxlint-disable-next-line no-empty-pattern
	extraHTTPHeaders: async ({}, use, info) => {
		await use(info.project.name === 'app' ? {} : { 'x-forwarded-for': newAddress() });
	},
	examples: [false, { option: true }],
	// Specs start on an empty device, as one whose examples were removed.
	context: async ({ context, examples }, use) => {
		if (!examples) {
			await context.addInitScript(() => {
				// A sandboxed or error document denies storage.
				try {
					localStorage.setItem('torsel.examples', 'removed');
				} catch {
					return;
				}
			});
		}
		await use(context);
	},
	account: async ({ context }, use) => {
		const account = newAccount();
		await signIn(context, account);
		await use(account);
	},
	pageErrors: [
		async ({ page }, use) => {
			const errors: string[] = [];
			watchErrors(page, errors);
			await use(errors);
			expect(errors, 'the page logged errors').toEqual([]);
		},
		{ auto: true }
	]
});

export { expect };

/** A read and write API token of the signed-in account. */
export async function mint(request: APIRequestContext, label = 'e2e'): Promise<string> {
	const minted = await request.post('/api/auth/tokens', { data: { label } });
	expect(minted.status()).toBe(201);
	return ((await minted.json()) as { token: string }).token;
}

/** The account's owner signed in on a device: what may say yes on a card. */
export function ownerToken(account: Account, database?: string): string {
	return issued(account, (db, id) => issueToken(db, id, 'Owner', 'device').token, database);
}

/** One MCP tool call with `token`, as a connected tool makes it. */
export async function rpc(
	request: APIRequestContext,
	token: string,
	name: string,
	args: unknown
): Promise<{ isError?: boolean; content: { text: string }[] }> {
	const answer = await request.post('/api/mcp', {
		headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
		data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }
	});
	const body = await answer.text();
	const json = body.startsWith('{') ? body : (/^data: (.*)$/mu.exec(body)?.[1] ?? '');
	return (JSON.parse(json) as { result: { isError?: boolean; content: { text: string }[] } })
		.result;
}

/** The smallest workbook Excel would open: one sheet, deflated, no styles. */
export function workbook(sheet: string): Buffer {
	const entries: Record<string, string> = {
		'xl/workbook.xml': '<workbook><sheets><sheet name="Sheet1" r:id="rId1"/></sheets></workbook>',
		'xl/_rels/workbook.xml.rels':
			'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
		'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`
	};
	const parts: Buffer[] = [];
	const centrals: Buffer[] = [];
	let offset = 0;
	for (const [name, text] of Object.entries(entries)) {
		const data = deflateRawSync(Buffer.from(text));
		const file = Buffer.from(name);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(8, 8);
		local.writeUInt32LE(data.length, 18);
		local.writeUInt16LE(file.length, 26);
		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(8, 10);
		central.writeUInt32LE(data.length, 20);
		central.writeUInt16LE(file.length, 28);
		central.writeUInt32LE(offset, 42);
		parts.push(local, file, data);
		centrals.push(central, file);
		offset += local.length + file.length + data.length;
	}
	const directory = Buffer.concat(centrals);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(Object.keys(entries).length, 10);
	end.writeUInt32LE(directory.length, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...parts, directory, end]);
}

/** Another device writes `to` over the row cell, or the `kind`'s value, holding `from`. */
export async function writtenElsewhere(
	request: APIRequestContext,
	from: string | number,
	to: string | number,
	kind: Rec['kind'] = 'row'
) {
	let found: { rec: Rec; key: string } | undefined;
	await expect
		.poll(async () => {
			const response = await request.post('/api/sync', {
				...RETRY_RESET,
				data: { watermark: 0, push: [] }
			});
			for (const rec of ((await response.json()) as { records: Rec[] }).records) {
				const key = Object.keys(rec.data).find((name) => rec.data[name] === from);
				if (rec.kind === kind && key !== undefined) found = { rec, key };
			}
			return found !== undefined;
		})
		.toBe(true);
	const { rec, key } = found as { rec: Rec; key: string };
	const push = [{ ...rec, data: { [key]: to }, clocks: { [key]: new Hlc('other').tick() } }];
	await request.post('/api/sync', { ...RETRY_RESET, data: { watermark: 0, push } });
}

export const SERVER_EVENTS = new Set(['signup', 'table_created', 'rows_added']);

type Counted = { name: string; data: Record<string, unknown> };

export async function counted(request: APIRequestContext, account: string): Promise<Counted[]> {
	const response = await request.get(`${process.env.TORSEL_TEST_UMAMI}/__hits?account=${account}`);
	const hits = (await response.json()) as UmamiHit[];
	return hits
		.map(({ body }) => (JSON.parse(body) as { payload: Counted }).payload)
		.filter(({ name }) => !SERVER_EVENTS.has(name));
}

/** Every event of the account's launches, in order, less the slow actions, which the machine's load decides. */
export async function replayed(request: APIRequestContext, account: string): Promise<string[]> {
	const events = await counted(request, account);
	return events
		.filter(({ name }) => name !== 'slow_action')
		.sort(
			(a, b) => Number(a.data.at) - Number(b.data.at) || Number(a.data.seq) - Number(b.data.seq)
		)
		.map(({ name, data }) =>
			[
				name,
				name === 'screen_opened' && data.screen,
				data.from,
				data.how,
				data.action,
				data.reason,
				data.picker
			]
				.filter(Boolean)
				.join(' ')
		);
}

/** A day taken from the calendar already open, which then goes. */
export async function pickDay(
	page: Page,
	day: string,
	press: (target: Locator) => Promise<void>
): Promise<void> {
	const calendar = page.getByRole('dialog');
	const earlier = calendar.getByRole('button', { name: 'Previous month' });
	const name = new Date(`${day}T12:00`).toLocaleDateString('en-US', { dateStyle: 'full' });
	const cell = calendar.getByRole('button', { name, exact: true });
	await expect(earlier).toBeVisible();
	// The 1st can open its month with no day of the one before.
	if (!(await cell.isVisible())) await press(earlier);
	await press(cell);
	await expect(calendar).toHaveCount(0);
}
