import assistant from '../../src/lib/i18n/assistant.ts';
import changes from '../../src/lib/i18n/changes.ts';
import { expect, mint, openAsk, rpc, script, seedLifts, test } from './harness.ts';

test.use({ locale: 'en-US' });

test('a change card words its settings, and follows the language of the screen', async ({
	page,
	context,
	browser,
	account
}) => {
	void account;
	const path = await seedLifts(context.request);
	const key = await script(context.request, [
		{
			blocks: [
				{
					type: 'tool',
					id: 'toolu_fill',
					name: 'update_field',
					input: {
						base: 'Gym',
						table: 'Lifts',
						field: 'Kg',
						fill: { prompt: 'usual load for {Exercise}', web: true }
					}
				},
				{
					type: 'tool',
					id: 'toolu_view',
					name: 'update_view',
					input: { base: 'Gym', table: 'Lifts', view: 'Entry', name: 'Log' }
				}
			]
		},
		{ blocks: [{ type: 'text', text: 'Done.' }] }
	]);
	await page.goto(path);
	await openAsk(page);
	await page.getByPlaceholder('Ask about your tables').fill(`${key} fill the loads`);
	await page.getByRole('button', { name: 'Send' }).click();

	const cards = page.getByTestId('thread').getByTestId('change');
	await expect(cards).toHaveCount(2);
	await expect(cards.first()).toContainText(assistant.en.changeField('Kg', 'Lifts'));
	await expect(cards.first()).toContainText(
		changes.en.filled('usual load for {Exercise}', true, false)
	);
	await expect(cards.first()).not.toContainText('[object');
	await page.screenshot({ path: test.info().outputPath('cards-en.png') });

	const french = await browser.newContext({
		...test.info().project.use,
		locale: 'fr-FR',
		storageState: await context.storageState()
	});
	const other = await french.newPage();
	await other.goto(page.url());
	await openAsk(other, 'Demander');
	await other.getByRole('button', { name: 'Historique' }).click();
	await other.getByRole('button', { name: /^fill the loads/u }).click();
	const shown = other.getByTestId('thread').getByTestId('change');
	await expect(shown.first()).toContainText(assistant.fr.changeField('Kg', 'Lifts'));
	await expect(shown.first()).toContainText(changes.fr.labels.fill);
	await other.screenshot({ path: test.info().outputPath('cards-fr.png') });
	await french.close();
});

test('the change cards a connected tool wrote read in the language of the screen', async ({
	context,
	browser,
	account
}) => {
	void account;
	// A tool sends no language: these are stored in English.
	const token = await mint(context.request, 'TEST tool');
	const call = async (name: string, args: Record<string, unknown>) => {
		const answer = await rpc(context.request, token, name, args);
		expect(answer.isError, answer.content[0].text).toBeFalsy();
		return JSON.parse(answer.content[0].text) as Record<string, unknown>;
	};
	await call('create_base', { name: 'TEST cuisine' });
	await call('create_table', {
		name: 'Repas',
		fields: [
			{ name: 'Plat', type: 'text' },
			{ name: 'Moment', type: 'choice', choices: ['Dîner'] }
		]
	});
	const added = await call('add_rows', {
		table: 'Repas',
		rows: [{ Plat: 'Soupe', Moment: 'Dîner' }]
	});
	const [soupe] = added.added as string[];
	await call('update_rows', {
		table: 'Repas',
		updates: [{ id: soupe, values: { Plat: 'Velouté' } }]
	});
	await call('update_field', { table: 'Repas', field: 'Moment', choices: ['DÎNER'] });

	const french = await browser.newContext({
		...test.info().project.use,
		locale: 'fr-FR',
		storageState: await context.storageState()
	});
	const page = await french.newPage();
	await page.goto(added.url as string);
	await openAsk(page, 'Demander');
	await page.getByRole('button', { name: 'Historique' }).click();
	await page.getByRole('button', { name: /^TEST tool/u }).click();

	const cards = page.getByTestId('thread').getByTestId('change');
	const words = assistant.fr;
	await expect(cards).toContainText([
		words.newBase('TEST cuisine'),
		words.newTable('Repas'),
		words.addRows(1, 'Repas'),
		words.changeRows(1, 'Repas'),
		words.changeField('Moment', 'Repas')
	]);
	await cards.last().scrollIntoViewIfNeeded();
	await page.screenshot({ path: test.info().outputPath('mcp-cards-fr.png') });
	await french.close();
});
