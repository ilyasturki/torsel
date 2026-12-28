import { expect, menuItem, openAsk, script, seedLifts, test } from './harness.ts';

test('the assistant’s question ends the turn and is answered by a choice, a key or words', async ({
	page,
	context,
	account
}) => {
	void account;
	const lifts = await seedLifts(context.request);
	const ask = (id: string, input: object) => ({
		blocks: [{ type: 'tool' as const, id, name: 'ask', input }]
	});
	const key = await script(context.request, [
		ask('toolu_bench', { question: 'Which bench?', options: ['Flat bench', 'Incline bench'] }),
		ask('toolu_days', {
			question: 'Which days?',
			options: ['Monday', 'Wednesday', 'Friday'],
			many: 'Plan these days'
		}),
		{ blocks: [{ type: 'text', text: 'Planned.' }] }
	]);
	await page.goto(lifts);
	await openAsk(page);
	const box = page.locator('#ask-input');
	await box.fill(`${key} bench 80`);
	await box.press('Enter');

	const thread = page.getByTestId('thread');
	const bench = thread.getByRole('group', { name: 'Which bench?' });
	await expect(bench.getByRole('button')).toHaveCount(2);
	await expect(box).toHaveAttribute('placeholder', 'Or answer something else');
	const seen = async () =>
		(await (await context.request.get(`${process.env.TORSEL_TEST_FAKE}/__seen?key=${key}`)).json())
			.requests as { messages: unknown[] }[];
	expect(await seen()).toHaveLength(1);

	await page.reload();
	if (!(await box.isVisible())) await openAsk(page);
	await expect(bench.getByRole('button')).toHaveCount(2);
	// Typed in another box of the panel, a digit stays in that box.
	if (test.info().project.name !== 'phone') {
		await thread.getByText('bench 80').hover();
		await thread.getByRole('button', { name: 'More' }).click();
		await menuItem(page, 'Save as a prompt').click();
		const name = page.locator('input:focus');
		await name.fill('');
		await name.press('1');
		await expect(name).toHaveValue('1');
		await name.press('Escape');
		expect(await seen()).toHaveLength(1);
	}
	// From the panel, not from the box nor the table behind it.
	await bench.getByRole('button').first().focus();
	await page.keyboard.press('2');

	const days = thread.getByRole('group', { name: 'Which days?' });
	await expect(days).toBeVisible();
	await expect(bench).toHaveCount(0);
	await expect(thread.getByText('Which bench?')).toBeVisible();
	await expect(thread.getByText('Incline bench', { exact: true })).toBeVisible();
	await days.getByRole('checkbox', { name: 'Monday' }).check();
	await days.getByRole('checkbox', { name: 'Friday' }).check();
	await days.getByRole('button', { name: 'Plan these days' }).click();

	await expect(thread.getByText('Planned.')).toBeVisible();
	await expect(thread.getByText('Monday, Friday')).toBeVisible();
	await expect(thread.getByRole('group')).toHaveCount(0);
	expect(await seen()).toHaveLength(3);
});

test('a message that never reached the server is kept, and sent again on retry', async ({
	page,
	context,
	account,
	pageErrors
}) => {
	void account;
	const lifts = await seedLifts(context.request);
	const key = await script(context.request, [{ blocks: [{ type: 'text', text: 'Noted.' }] }]);
	await page.goto(lifts);
	await openAsk(page);
	const box = page.locator('#ask-input');
	const lost = '**/api/ai/threads/*/messages';
	await page.route(lost, (route) => route.abort());
	await box.fill(`${key} squat 100`);
	await box.press('Enter');

	const thread = page.getByTestId('thread');
	const retry = thread.getByRole('button', { name: 'Retry' });
	await expect(retry).toBeVisible();
	expect(pageErrors.splice(0)).toEqual(['console: Failed to load resource: net::ERR_FAILED']);
	await expect(thread.getByText(`${key} squat 100`)).toBeVisible();
	await page.unroute(lost);
	await retry.click();
	await expect(thread.getByText('Noted.')).toBeVisible();
	await expect(thread.getByText(`${key} squat 100`)).toHaveCount(1);
});
