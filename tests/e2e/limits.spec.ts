import {
	cell,
	editCell,
	expect,
	gridOnly,
	seedLifts,
	signIn,
	test,
	watchErrors,
	deleteTable
} from './harness.ts';

const LONGEST = 50_000;
const LIMIT = 'A cell holds up to 50,000 characters.';

test('a cell keeps what it held when more than it holds is pasted in', async ({
	page,
	context,
	account
}) => {
	gridOnly();
	void account;
	await page.goto(await seedLifts(context.request));
	await cell(page, 'Squat').dblclick();
	const input = page.getByRole('gridcell').getByRole('textbox');
	await input.fill('x'.repeat(LONGEST + 1));
	await expect(page.getByText(LIMIT)).toBeVisible();
	await expect(input).toHaveValue('Squat');
	await input.press('Escape');
	await editCell(page, 'Squat', 'Front squat');
});

test('a cell longer than the limit, written by an older version, reaches the other devices', async ({
	page,
	context,
	account
}) => {
	void account;
	const path = await seedLifts(context.request);
	const pulled = await context.request.post('/api/sync', { data: { watermark: 0, push: [] } });
	const { records } = (await pulled.json()) as {
		records: { kind: string; data: Record<string, unknown>; clocks: Record<string, string> }[];
	};
	const row = records.find((rec) => rec.kind === 'row');
	if (row === undefined) throw new Error('no row');
	const [key] = Object.entries(row.data).find(([, value]) => value === 'Squat') ?? [''];
	const clock = `${Date.now().toString(36).padStart(9, '0')}.0000.old`;
	const pushed = await context.request.post('/api/sync', {
		data: {
			watermark: 0,
			push: [
				{ ...row, id: '', data: {}, clocks: {} },
				{
					...row,
					data: { [key]: `Long ${'x'.repeat(600_000)}` },
					clocks: { [key]: clock }
				}
			]
		}
	});
	expect(pushed.status()).toBe(200);
	expect(await pushed.json()).toMatchObject({ rejected: [0] });
	await page.goto(path);
	await expect(
		page
			.getByRole('gridcell', { name: /^Long x/u })
			.or(page.locator('[data-row]').getByText(/^Long x/u))
	).toBeVisible();
});

test('a row too large for the server is named, and the rest syncs', async ({
	page,
	browser,
	account,
	pageErrors
}) => {
	test.slow();
	const columns = Array.from({ length: 90 }, (_, at) => `c${at}`);
	const wide = columns.map((name) => name + 'x'.repeat(LONGEST - name.length)).join(',');
	await page.goto('/app');
	await page.getByRole('button', { name: 'Import a file', exact: true }).click();
	await page.getByLabel('File to import').setInputFiles({
		name: 'big.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from(
			[`name,${columns.join(',')}`, `Giant,${wide}`, `Small${','.repeat(90)}`].join('\n')
		)
	});
	await page.getByRole('dialog').getByRole('button', { name: 'Import', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'big' })).toBeVisible();
	const named = page.getByText('Couldn’t sync "Giant" in "big": too large');
	await expect(named).toBeVisible();

	const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
	await signIn(other, account);
	const second = await other.newPage();
	watchErrors(second, pageErrors);
	await second.goto(new URL(page.url()).pathname);
	await expect(cell(second, 'Small')).toBeVisible();
	await expect(cell(second, 'Giant')).toHaveCount(0);
	await other.close();

	await deleteTable(page);
	await expect(named).toHaveCount(0);
});
