import { randomUUID } from 'node:crypto';

import type { FakeJudge, FakeStep } from '../../../../tests/e2e/fake-anthropic.ts';
import { startFake } from '../../../../tests/e2e/fake-anthropic.ts';
import type { TurnEvent } from '../../core/thread.ts';
import type { Database } from '../db/client.ts';
import { runTurn } from './assistant.ts';
import { createThread } from './threads.ts';

export type Results = Extract<TurnEvent, { type: 'result' }>[];

export type Assistant = {
	/** One message of the person and the turn it starts, the model playing `steps`; its tool results. */
	say(
		prompt: string,
		steps: FakeStep['blocks'][],
		thread?: string,
		kind?: 'send' | 'edit'
	): Promise<Results>;
	thread(): string;
	/** What the check of an address answers. */
	judge: FakeJudge;
	/** What the last message's checks sent the model. */
	judged(): Promise<{ system: string; messages: { content: string }[] }[]>;
	/** What the last message's requests sent the model. */
	sent(): Promise<{ tools: { name: string }[]; messages: unknown[] }[]>;
	close(): void;
};

export async function assistantFor(db: () => Database, user: () => string): Promise<Assistant> {
	const fake = await startFake();
	const before = { url: process.env.ANTHROPIC_BASE_URL, key: process.env.ANTHROPIC_API_KEY };
	process.env.ANTHROPIC_BASE_URL = fake.url;
	process.env.ANTHROPIC_API_KEY = 'fake';
	let last = '';
	// The fake finds its script by the key in the whole conversation: one per thread.
	const keys = new Map<string, string>();
	const assistant: Assistant = {
		thread: () => last,
		judge: {},
		async judged() {
			const seen = await fetch(`${fake.url}/__seen?key=${keys.get(last)}`);
			return ((await seen.json()) as { judges: never[] }).judges;
		},
		async sent() {
			const seen = await fetch(`${fake.url}/__seen?key=${keys.get(last)}`);
			const { requests } = (await seen.json()) as {
				requests: { body: { tools: { name: string }[]; messages: unknown[] } }[];
			};
			return requests.map(({ body }) => body);
		},
		async say(prompt, steps, thread, kind = 'send') {
			last = thread ?? createThread(db(), user(), prompt).id;
			const key = keys.get(last) ?? randomUUID();
			keys.set(last, key);
			await fetch(`${fake.url}/__script?key=${key}`, {
				method: 'POST',
				body: JSON.stringify({
					judge: assistant.judge,
					steps: [
						...steps.map((blocks) => ({ blocks })),
						{ blocks: [{ type: 'text', text: 'Done.' }] }
					]
				})
			});
			const events: TurnEvent[] = [];
			const beside: Promise<unknown>[] = [];
			await runTurn({
				db: db(),
				userId: user(),
				threadId: last,
				ask: {
					kind,
					prompt: `${prompt} (${key})`,
					context: { screen: 'home', base: null, table: null, view: null, rows: [], fields: [] },
					meta: { prompt: `${prompt} (${key})`, where: '' }
				},
				signal: new AbortController().signal,
				emit: (event) => events.push(event),
				beside,
				meter: () => undefined
			});
			await Promise.all(beside);
			const failure = events.find((event) => event.type === 'event');
			if (failure !== undefined) throw new Error(JSON.stringify(failure));
			return events.filter((event) => event.type === 'result');
		},
		close() {
			fake.close();
			for (const [name, value] of [
				['ANTHROPIC_BASE_URL', before.url],
				['ANTHROPIC_API_KEY', before.key]
			] as const) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
		}
	};
	return assistant;
}
