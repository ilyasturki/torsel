import { SvelteMap } from 'svelte/reactivity';

import { goto } from '$app/navigation';

import type { Change, Value } from '../core/model.ts';
import { DELETED } from '../core/model.ts';
import { compositeOf, partsMoved, partsWritten } from '../core/parts.ts';
import { takeBack } from '../core/untouched.ts';
import type { Step } from '../core/untouched.ts';
import type {
	Attachment,
	DeletedThread,
	Effect,
	EventKind,
	ThreadAction,
	ThreadContext,
	ThreadKind,
	ThreadRow,
	ThreadSummary,
	SavedPrompt,
	Suggestion,
	TurnEvent
} from '../core/thread.ts';
import { MAX_FILE_BYTES, UPLOAD_PART, droppedSeqs } from '../core/thread.ts';
import { assistant as words } from '../i18n/assistant.ts';
import { inLocale } from './summaries.ts';
import { shell as shellWords } from '../i18n/shell.ts';
import { reasonOf, record, refusedOffline } from './events.ts';
import { ApiError, NO_SERVER, OFFLINE, apiBase, request, streamLines } from './api.ts';
import { isOffline } from './reach.ts';
import type { Group } from './app.svelte.ts';
import { app } from './app.svelte.ts';
import { limitMessage, limitOf } from './limit.ts';
import type { Decision } from './local.ts';
import { HOME, SETTINGS, tableUrl } from './nav.ts';
import { me } from './session.svelte.ts';
import { downloadBackup, downloadCsv } from './shell.svelte.ts';
import { syncNow } from './sync.svelte.ts';
import { showToast } from './toast.svelte.ts';

type LiveBlock = { type: string; text?: string; input?: unknown };

export type Upload = Attachment & { received: number; failed: boolean };

const AVAILABLE = 'torsel.assistant';

/** The server's last answer on this device: the header draws Ask in its place before asking again. */
function lastAvailable(): boolean | null {
	try {
		const kept = localStorage.getItem(AVAILABLE);
		return kept === null ? null : kept === 'yes';
	} catch {
		return null;
	}
}

export const assistant = $state({
	available: lastAvailable(),
	id: null as string | null,
	title: '',
	kind: 'assistant' as ThreadKind,
	rows: [] as ThreadRow[],
	actions: [] as ThreadAction[],
	threads: [] as ThreadSummary[],
	listing: false,
	busy: false,
	// The tool the turn is calling, named on the step line while it works.
	step: null as string | null,
	// The request offered after the last reply, until the next message or thread.
	// Bumped each time the assistant shows the person another screen.
	moved: 0,
	// A phone screen it opened covers the conversation: which one, and how many rows the person had added.
	answer: null as { thread: string | null; rows: number } | null
});

export const offer = $state({ key: '', list: [] as Suggestion[] });

const offered = new Map<string, Suggestion[]>();

export async function loadSuggestions(
	table: string | null,
	view: string | null,
	today: string
): Promise<void> {
	const tables =
		table === null
			? app.ws.bases().flatMap((base) => app.ws.tables(base.id).map((t) => t.id))
			: [table];
	const key = [table, view, today, ...tables.map((id) => app.ws.rows(id).length)].join('|');
	if (offer.key === key) return;
	offer.key = key;
	const known = offered.get(key);
	if (known !== undefined) {
		offer.list = known;
		return;
	}
	offer.list = [];
	try {
		const { suggestions } = await request<{ suggestions: Suggestion[] }>('/api/ai/suggestions', {
			method: 'POST',
			body: { table, view, today }
		});
		offered.set(key, suggestions);
		if (offer.key === key) offer.list = suggestions;
	} catch {
		// A hint the app can do without: offline or refused, the thread starts blank.
		if (offer.key === key) offer.key = '';
	}
}

// null until the server has answered once.
export const saved = $state({ list: null as SavedPrompt[] | null });

export async function loadSaved(): Promise<void> {
	if (saved.list !== null) return;
	try {
		saved.list = await request<SavedPrompt[]>('/api/ai/prompts');
	} catch {
		// Offline the assistant can't run either: / lists nothing until the next try.
	}
}

function sortSaved(list: SavedPrompt[]): SavedPrompt[] {
	return list.toSorted((a, b) => a.name.localeCompare(b.name));
}

export async function savePrompt(name: string, text: string): Promise<void> {
	try {
		const made = await request<SavedPrompt>('/api/ai/prompts', {
			method: 'POST',
			body: { name, text }
		});
		saved.list = sortSaved([...(saved.list ?? []), made]);
		showToast(words.promptSaved);
	} catch (error) {
		toastProblem(error);
	}
}

export async function deleteSaved(prompt: SavedPrompt): Promise<void> {
	saved.list = (saved.list ?? []).filter((other) => other.id !== prompt.id);
	try {
		await request(`/api/ai/prompts/${prompt.id}`, { method: 'DELETE' });
		showToast(words.savedDeleted, () => void savePrompt(prompt.name, prompt.text));
	} catch (error) {
		saved.list = sortSaved([...(saved.list ?? []), prompt]);
		toastProblem(error);
	}
}

/** Rows just written, by the assistant or a person, standing out in place for a moment. */
export const fresh = new SvelteMap<string, 'written' | 'added'>();

const FRESH_MS = 3000;

const THREAD_META = 'thread';

let controller: AbortController | null = null;

let stopped: string | null = null;

let flushing: Promise<void> = Promise.resolve();

async function deliver(thread: string, decisions: Decision[]): Promise<void> {
	try {
		await request(`/api/ai/threads/${thread}/decisions`, {
			method: 'POST',
			body: { decisions: decisions.map(({ id, status }) => ({ id, status })) }
		});
	} catch (error) {
		// A thread that's gone will never take them; anything else, the next flush tries again.
		if (!(error instanceof ApiError && error.status === 404)) {
			return;
		}
	}
	await app.delivered(decisions);
}

/** Decisions held for threads under this account; another account's would be refused. */
async function owed(): Promise<Decision[]> {
	const held = await app.decisions();
	if (held.length === 0 || !me.account || (await app.meta<string>('owner')) !== me.account.id) {
		return [];
	}
	return held;
}

function flushDecisions(): Promise<void> {
	flushing = flushing
		.then(async () => {
			const held = await owed();
			for (const thread of new Set(held.map((decision) => decision.thread))) {
				await deliver(
					thread,
					held.filter((decision) => decision.thread === thread)
				);
			}
		})
		.catch(() => undefined);
	return flushing;
}

function decide(action: ThreadAction, status: ThreadAction['status']): void {
	action.status = status;
	app.decide({ thread: assistant.id as string, id: action.id, status });
	void flushDecisions();
}

/** The decision is already on its way to disk, in the transaction of the change it belongs to. */
function changed(action: ThreadAction | undefined, status: ThreadAction['status']): void {
	if (action !== undefined) {
		action.status = status;
	}
	void flushDecisions();
}

export function markFresh(action: ThreadAction): void {
	const rows = action.changes.filter((change) => change.kind === 'row').map((change) => change.id);
	lightUp(rows, 'written');
}

export function lightUp(rows: string[], how: 'written' | 'added' = 'added'): void {
	for (const id of rows) {
		fresh.set(id, how);
	}
	setTimeout(() => {
		for (const id of rows) {
			fresh.delete(id);
		}
	}, FRESH_MS);
}

/** On another device a change's records can arrive ahead of its decision, and applying again would overwrite later edits. */
function alreadyApplied(action: ThreadAction): boolean {
	return action.changes.every((change) => {
		const rec = app.ws.get(change.id);
		const composite = compositeOf(change.kind);
		return (
			rec !== undefined &&
			Object.entries(change.set).every(
				([key, value]) =>
					!app.canWrite(change, [key]) ||
					(key === composite
						? partsMoved(rec.data[key], value, partsWritten(action.before, change.id, key))
								.length === 0
						: JSON.stringify(rec.data[key] ?? null) === JSON.stringify(value))
			)
		);
	});
}

// `$state` proxies plain arrays only: an import's tens of thousands of changes stay as they came.
class Changes extends Array<Change> {}

const unproxied = (action: ThreadAction): ThreadAction => ({
	...action,
	changes: Changes.from(action.changes),
	before: Changes.from(action.before)
});

// IndexedDB can't clone a state proxy; the cast stops `snapshot` recursing through `Value`.
const plain = (changes: Change[]): Change[] => $state.snapshot(changes as unknown[]) as Change[];

function applyAction(action: ThreadAction): void {
	if (alreadyApplied(action)) {
		decide(action, 'applied');
		return;
	}
	applyAs(action);
}

/** An action's changes, each touching only the choices or settings it wrote. */
function made(action: ThreadAction): Change[] {
	return plain(action.changes).map((change) => {
		const key = compositeOf(change.kind);
		if (key === undefined || !(key in change.set)) return change;
		const parts = partsWritten(plain(action.before), change.id, key);
		return parts === undefined ? change : { ...change, parts };
	});
}

/** Applies an action as a step of the history; a decision of its own when the write gate left nothing to apply. */
function applyAs(action: ThreadAction, changes = made(action)): void {
	const group = app.apply(changes, inLocale(action.summary), 'ai', {
		thread: assistant.id as string,
		id: action.id
	});
	if (group === null) {
		decide(action, 'applied');
		return;
	}
	changed(action, 'applied');
	markFresh(action);
}

/** Applies what this device hasn't yet, in the order it came. */
function settle(): void {
	for (const action of assistant.actions) {
		if (action.status === 'pending') {
			applyAction(action);
		}
	}
}

/** Undoes one change: by its step while this device holds it, else by its stored before-values. */
function undoOne(action: ThreadAction): void {
	if (action.status !== 'applied' || action.connection) return;
	const group = app.history.find((item) => item.action === action.id);
	if (group !== undefined) {
		const step = app.undo(group.id);
		if (step?.done === 'none') showToast(shellWords.leftAlone);
		if (step?.done === 'some') showToast(shellWords.undidSome(inLocale(action.summary)));
		return;
	}
	const latest = new Map<string, Record<string, Value>>();
	const wrote = plain(action.changes).map(({ id, set }) => {
		const soFar = { ...latest.get(id), ...set };
		latest.set(id, soFar);
		return soFar;
	});
	// `before` runs last change first, and one action may write a cell twice.
	const before: Step[] = plain(action.before).map((change, at) => ({
		...change,
		wrote: wrote[wrote.length - 1 - at]
	}));
	const left = before.some(
		(change) =>
			takeBack(app.ws.records.get(change.id), { ...change, wrote: latest.get(change.id) }).left
	);
	if (app.apply(before, words.undoSummary(inLocale(action.summary))) === null) {
		showToast(left ? shellWords.leftAlone : shellWords.syncedRefused);
		return;
	}
	if (left) showToast(shellWords.undidSome(inLocale(action.summary)));
	decide(action, 'undone');
}

function redoOne(action: ThreadAction): void {
	if (action.status !== 'undone') return;
	const group = app.undone.find((item) => item.action === action.id);
	if (group !== undefined) {
		const step = app.redo(group.id);
		if (step?.done === 'none') showToast(shellWords.leftAlone);
		if (step?.done === 'some') showToast(shellWords.redidSome(inLocale(action.summary)));
		return;
	}
	applyAs(action, redone(action));
}

/** What a change made, made again: a record its undo deleted comes back too. */
function redone(action: ThreadAction): Change[] {
	const revived = new Set(
		action.before.filter((change) => change.set[DELETED] === true).map((change) => change.id)
	);
	return made(action).map((change) =>
		revived.has(change.id) && !(DELETED in change.set)
			? { ...change, set: { ...change.set, [DELETED]: null } }
			: change
	);
}

export async function approveReach(action: ThreadAction): Promise<void> {
	await request(`/api/ai/threads/${assistant.id}/actions/${encodeURIComponent(action.id)}`, {
		method: 'POST'
	});
	if (action.connection?.ask === 'reach') action.connection.approved = true;
}

export async function withdrawReach(action: ThreadAction): Promise<void> {
	await request(`/api/ai/threads/${assistant.id}/actions/${encodeURIComponent(action.id)}`, {
		method: 'DELETE'
	});
	if (action.connection?.ask !== 'reach') return;
	const { urls } = action.connection;
	// The server took back every card covering one of these addresses.
	for (const { connection } of assistant.actions) {
		if (connection?.ask === 'reach' && connection.urls.some((url) => urls.includes(url))) {
			delete connection.approved;
		}
	}
}

export function undoChange(action: ThreadAction): void {
	undoOne(action);
}

export function redoChange(action: ThreadAction): void {
	redoOne(action);
}

/** The writes of a turn, which it can undo together; a question about a service is none. */
export function turnActions(turn: number): ThreadAction[] {
	return assistant.actions.filter((action) => action.turn === turn && !action.connection);
}

/** The last change first, so each one finds the records the next undo restores as it left them. */
export function undoTurn(turn: number): void {
	for (const action of turnActions(turn).toReversed()) {
		undoOne(action);
	}
}

export function redoTurn(turn: number): void {
	for (const action of turnActions(turn)) {
		redoOne(action);
	}
}

const openAction = (id: string | undefined): ThreadAction | undefined =>
	assistant.actions.find((candidate) => candidate.id === id);

function stepped(group: Group, status: ThreadAction['status']): void {
	if (group.action === undefined) return;
	const action = openAction(group.action);
	// A step saved before steps named their thread: only the open thread can say whose it is.
	if (action !== undefined && group.thread === undefined) {
		app.decide({ thread: assistant.id as string, id: action.id, status });
	}
	changed(action, status);
}

app.onUndo = (group) => stepped(group, 'undone');

app.onRedo = (group) => stepped(group, 'applied');

app.onSynced = () => void flushDecisions();

app.onDecided = (decisions) => {
	for (const { id, status } of decisions) {
		const action = openAction(id);
		if (action !== undefined) {
			action.status = status;
		}
	}
};

function perform(effect: Effect): void {
	if (effect.kind === 'undo') {
		const action = openAction(effect.id);
		if (action !== undefined) undoOne(action);
		return;
	}
	assistant.moved += 1;
	if (effect.kind === 'open') {
		void goto(tableUrl(effect.table, effect.view ?? undefined));
	} else if (effect.kind === 'home') {
		void goto(HOME);
	} else if (effect.kind === 'settings') {
		void goto(SETTINGS);
	} else if (effect.kind === 'csv') {
		downloadCsv(effect.table, effect.view);
	} else {
		downloadBackup();
	}
}

function pushEvent(kind: EventKind, message: string): void {
	assistant.rows.push({ seq: 0, role: 'event', content: { kind, message }, meta: null });
}

function blocksOf(row: ThreadRow | undefined): LiveBlock[] {
	return row?.content as LiveBlock[];
}

function onEvent(event: TurnEvent): void {
	const rows = assistant.rows;
	const live = rows.findLast((row) => row.role === 'assistant');

	switch (event.type) {
		case 'turn': {
			const asked = rows.findLast((row) => row.role === 'user' && row.meta !== null);
			if (asked !== undefined && asked.seq === 0) asked.seq = event.seq;
			break;
		}
		case 'assistant':
			rows.push({ seq: 0, role: 'assistant', content: [], meta: null });
			break;
		case 'block':
			if (
				(event.block.type === 'tool_use' || event.block.type === 'server_tool_use') &&
				event.block.name !== undefined
			) {
				assistant.step = event.block.name;
			}
			blocksOf(live)[event.index] =
				event.block.type === 'text'
					? { type: 'text', text: '' }
					: event.block.type === 'tool_use'
						? { ...event.block, input: {} }
						: event.block;
			break;
		case 'text':
			blocksOf(live)[event.index].text += event.text;
			break;
		case 'input':
			blocksOf(live)[event.index].input = event.input;
			break;
		case 'result': {
			rows.push({
				seq: 0,
				role: 'user',
				content: [
					{
						type: 'tool_result',
						tool_use_id: event.id,
						is_error: event.isError,
						content: event.content
					}
				],
				meta: null
			});
			if (event.action !== null) {
				assistant.actions.push(unproxied(event.action));
				settle();
			}
			if (event.pull) void syncNow();
			if (event.effect !== null) {
				perform(event.effect);
			}
			break;
		}
		case 'event':
			pushEvent(event.event.kind, event.event.message);
			break;
		default:
			break;
	}
}

export function toastProblem(error: unknown): void {
	refusedOffline('assistant', error);
	showToast(problemOf(error));
}

function problemOf(error: unknown): string {
	if (error instanceof ApiError) {
		const limit = error.status === 429 ? limitOf(error.payload) : null;
		if (limit !== null) {
			return limitMessage(limit);
		}
		return error.status === OFFLINE || error.status === NO_SERVER
			? words.needsServer
			: error.message;
	}
	return words.somethingWrong;
}

type Mode = 'send' | 'edit' | 'retry';

type Message = { prompt: string; context: ThreadContext; where: string; files: Attachment[] };

async function run(mode: Mode, message: Message | null): Promise<void> {
	if (message !== null) lastRun = { mode, message };
	assistant.busy = true;
	assistant.step = null;
	assistant.listing = false;
	const mine = new AbortController();
	controller = mine;
	const { signal } = mine;
	// Not randomUUID: a server on plain http has none.
	const turn = Math.random().toString(36).slice(2);
	// Past `done` the stream stays open only for the title: the next message needn't wait for it.
	const settled = (): void => {
		if (controller === mine) {
			assistant.busy = false;
			controller = null;
		}
	};
	let decisions: Decision[] = [];
	let answered = false;
	const asked = Date.now();
	let refusedHere = false;

	try {
		// Only edits not yet on the server need a sync first: the model reads the server's copy.
		await Promise.all([
			app.pending > 0 ? syncNow() : undefined,
			assistant.id === null && message !== null
				? request<ThreadSummary>('/api/ai/threads', {
						method: 'POST',
						body: { prompt: message.prompt }
					}).then((thread) => {
						assistant.id = thread.id;
						assistant.title = thread.title;
						void app.setMeta(THREAD_META, thread.id);
					})
				: undefined
		]);
		const thread = assistant.id as string;
		decisions = (await owed()).filter((decision) => decision.thread === thread);
		await streamLines<TurnEvent>(
			`/api/ai/threads/${thread}/messages`,
			{
				body: {
					mode,
					turn,
					stopped,
					...(message === null
						? {}
						: {
								prompt: message.prompt,
								context: message.context,
								where: message.where,
								files: message.files.map((file) => file.id)
							}),
					decisions: decisions.map(({ id, status }) => ({ id, status }))
				},
				signal
			},
			(event) => {
				if (event.type === 'done') {
					answered = true;
					if (!refusedHere) {
						record('assistant_answered', {
							seconds: Math.round((Date.now() - asked) / 1000)
						});
					}
					settled();
				} else if (event.type === 'title') {
					if (assistant.id === thread) assistant.title = event.title;
				} else {
					const kind = event.type === 'event' ? event.event.kind : undefined;
					if (kind === 'error' || kind === 'declined') {
						refusedHere = true;
						record('assistant_refused', { reason: kind === 'error' ? 'server' : 'model' });
					}
					onEvent(event);
				}
			}
		);
		answered = true;
	} catch (error) {
		// A stream that breaks while it waits for the title has already answered.
		if (!answered) {
			if (signal.aborted) {
				stopped = turn;
				pushEvent('stopped', words.stopped);
			} else {
				const status = error instanceof ApiError ? error.status : 500;
				record('assistant_refused', { reason: reasonOf(status) });
				pushEvent('error', problemOf(error));
			}
		}
	} finally {
		settled();
	}
	if (answered) void app.delivered(decisions);
	// The server's rows carry the seqs a later edit or retry names; a refused send left none there.
	if (assistant.id !== null && answered) {
		await refresh(assistant.id);
	}
}

export async function send(message: Message): Promise<void> {
	if (assistant.busy) return;
	assistant.rows.push({
		seq: 0,
		role: 'user',
		content: [],
		meta: {
			prompt: message.prompt,
			where: message.where,
			...(message.files.length > 0 ? { files: message.files } : {})
		}
	});
	await run('send', message);
}

/** The thread as the person reads it: what a retry or an edit took out is gone. */
function visible(rows: ThreadRow[]): ThreadRow[] {
	const dropped = droppedSeqs(rows);
	return rows.filter((row) => row.seq === 0 || !dropped(row.seq));
}

export function lastPrompt(): ThreadRow | undefined {
	return visible(assistant.rows).findLast((row) => row.role === 'user' && row.meta !== null);
}

// The last request, for a retry of one the server never stored.
let lastRun: { mode: Mode; message: Message } | null = null;

/** Runs the last turn again from where it failed or stopped. */
export async function retry(): Promise<void> {
	if (assistant.busy) return;
	const rows = visible(assistant.rows);
	while (rows.at(-1)?.role === 'event') rows.pop();
	const unsent = rows.at(-1);
	if (unsent?.role === 'user' && unsent.meta !== null && unsent.seq === 0 && lastRun !== null) {
		assistant.rows = rows;
		await run(lastRun.mode, lastRun.message);
		return;
	}
	if (assistant.id === null) return;
	const last = rows.at(-1);
	if (last?.role === 'assistant') rows.pop();
	assistant.rows = rows;
	await run('retry', null);
}

/** Takes back the last message and what its turn changed, then sends its new words. */
export async function edit(message: Message): Promise<void> {
	const asked = lastPrompt();
	if (assistant.busy || assistant.id === null || asked === undefined || asked.seq === 0) return;
	undoTurn(asked.seq);
	const rows = visible(assistant.rows);
	const at = rows.indexOf(asked);
	assistant.rows = [
		...rows.slice(0, at),
		{
			seq: 0,
			role: 'user',
			content: [],
			meta: {
				prompt: message.prompt,
				where: message.where,
				...(message.files.length > 0 ? { files: message.files } : {})
			}
		}
	];
	await run('edit', message);
}

export function stop(): void {
	controller?.abort();
}

async function refresh(id: string): Promise<void> {
	const thread = await request<ThreadSummary & { rows: ThreadRow[]; actions: ThreadAction[] }>(
		`/api/ai/threads/${id}`
	).catch(() => null);
	if (thread === null || assistant.id !== id || assistant.busy) return;
	const held = await app.decisions();
	assistant.title = thread.title;
	assistant.rows = thread.rows;
	assistant.actions = thread.actions.map((action) => {
		const local = assistant.actions.find((candidate) => candidate.id === action.id);
		return {
			...unproxied(action),
			status:
				held.find((decision) => decision.id === action.id)?.status ??
				(local !== undefined && local.status !== 'pending' ? local.status : action.status)
		};
	});
}

export async function openThread(id: string): Promise<void> {
	if (assistant.busy) stop();
	await flushDecisions();
	// Read ahead of the fetch: one delivered in between is then only said twice, never missed.
	const held = await app.decisions();
	const thread = await request<ThreadSummary & { rows: ThreadRow[]; actions: ThreadAction[] }>(
		`/api/ai/threads/${id}`
	);
	// A connected tool wrote on the server: its records must be here before a card reads or undoes them.
	if (thread.kind === 'tool') await syncNow().catch(() => undefined);
	assistant.id = thread.id;
	assistant.title = thread.title;
	assistant.kind = thread.kind;
	assistant.rows = thread.rows;
	assistant.actions = thread.actions.map((action) => ({
		...unproxied(action),
		status: held.find((decision) => decision.id === action.id)?.status ?? action.status
	}));
	assistant.listing = false;
	void app.setMeta(THREAD_META, thread.id);
	settle();
}

export function newThread(): void {
	stop();
	void flushDecisions();
	assistant.id = null;
	assistant.title = '';
	assistant.kind = 'assistant';
	assistant.rows = [];
	assistant.actions = [];
	assistant.listing = false;
	void app.setMeta(THREAD_META, null);
}

export function fetchThreads(): Promise<ThreadSummary[]> {
	return request<ThreadSummary[]>('/api/ai/threads');
}

export async function listThreads(): Promise<void> {
	assistant.threads = await fetchThreads().catch(() => assistant.threads);
}

export function showThreads(): void {
	assistant.listing = !assistant.listing;
}

export async function renameThread(id: string, title: string): Promise<void> {
	const renamed = await request<ThreadSummary>(`/api/ai/threads/${id}`, {
		method: 'PATCH',
		body: { title }
	});
	assistant.threads = assistant.threads.map((thread) => (thread.id === id ? renamed : thread));
	if (assistant.id === id) assistant.title = renamed.title;
}

export async function removeThread(id: string): Promise<void> {
	await request(`/api/ai/threads/${id}`, {
		method: 'DELETE',
		// It outlives the page: a reload must not bring the thread back.
		fetch: (url, init) => fetch(url, { ...init, keepalive: true })
	});
}

export function deletedThreads(): Promise<DeletedThread[]> {
	return request<DeletedThread[]>('/api/ai/threads?deleted');
}

export async function restoreThread(id: string): Promise<void> {
	await request(`/api/ai/threads/${id}/restore`, { method: 'POST' });
}

/** Leaves the list at once; the server keeps it for the toast's undo and for "Recently deleted". */
export function deleteThread(id: string): void {
	const at = assistant.threads.findIndex((thread) => thread.id === id);
	const removed = assistant.threads[at];
	if (removed === undefined) return;
	const wasOpen = assistant.id === id;
	assistant.threads = assistant.threads.filter((thread) => thread.id !== id);
	if (wasOpen) {
		newThread();
		assistant.listing = true;
	}
	const putBack = (): void => {
		assistant.threads = [
			...assistant.threads.slice(0, at),
			removed,
			...assistant.threads.slice(at)
		];
	};
	const sent = removeThread(id).then(
		() => true,
		(error: unknown) => {
			putBack();
			toastProblem(error);
			return false;
		}
	);
	showToast(words.threadDeleted, () => {
		void sent.then(async (gone) => {
			if (!gone) return;
			try {
				await restoreThread(id);
				putBack();
				if (wasOpen) {
					await openThread(id);
					assistant.listing = true;
				}
			} catch (error) {
				toastProblem(error);
			}
		});
	});
}

/** The last thread comes back with the app. */
export async function resumeThread(): Promise<void> {
	void flushDecisions();
	if (assistant.id === null) {
		const id = await app.meta<string | null>(THREAD_META);
		if (id) {
			await openThread(id).catch((error: unknown) =>
				isOffline(error) ? undefined : app.setMeta(THREAD_META, null)
			);
		}
	}
}

/** Whether this server can run the assistant; an unreachable server leaves the last answer standing. */
export async function checkAvailability(): Promise<void> {
	if (apiBase() === null) {
		assistant.available = false;
		return;
	}
	try {
		const health = await request<{ assistant?: boolean }>('/api/health');
		assistant.available = health.assistant === true;
		localStorage.setItem(AVAILABLE, assistant.available ? 'yes' : 'no');
	} catch {
		// Unreachable says nothing: null stays, so the header offers Ask as off instead of dropping it.
	}
}

/** Sends a file in parts the server's body limit takes, `progress` told each step. */
export async function upload(
	file: File,
	progress: (received: number) => void
): Promise<Attachment> {
	if (file.size > MAX_FILE_BYTES) {
		throw new ApiError(413, words.fileTooBig);
	}
	const attachment: Attachment = {
		id: crypto.randomUUID(),
		name: file.name,
		type: file.type,
		size: file.size
	};
	const query = new URLSearchParams({
		id: attachment.id,
		name: file.name,
		type: file.type,
		size: String(file.size)
	});
	for (let offset = 0; offset < file.size; offset += UPLOAD_PART) {
		const bytes = new Uint8Array(await file.slice(offset, offset + UPLOAD_PART).arrayBuffer());
		await request(`/api/ai/files?${query}&offset=${offset}`, { method: 'POST', bytes });
		progress(Math.min(file.size, offset + UPLOAD_PART));
	}
	return attachment;
}
