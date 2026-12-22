import assistant from '../../src/lib/i18n/assistant.ts';
import changes from '../../src/lib/i18n/changes.ts';
import { expect, openAsk, script, seedLifts, test } from './harness.ts';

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
