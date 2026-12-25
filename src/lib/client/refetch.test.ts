import { describe, expect, it, vi } from 'vitest';

import { refetcher } from './refetch.ts';

describe('asking for a list again', () => {
	it('runs once more for whoever arrives while an answer is on its way', async () => {
		const answers: (() => void)[] = [];
		const load = refetcher(() => new Promise<void>((resolve) => void answers.push(resolve)));

		const first = load();
		let told = false;
		const late = Promise.all([load(), load()]).then(() => (told = true));
		answers[0]();
		await first;
		await vi.waitFor(() => expect(answers).toHaveLength(2));
		expect(told).toBe(false);
		answers[1]();
		await late;

		expect(answers).toHaveLength(2);
	});
});
