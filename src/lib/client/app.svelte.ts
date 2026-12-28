import type { Actor, Target } from '../core/access.ts';
import { allowed, canAddRows, canEditValues, canWrite } from '../core/access.ts';
import { chartSetup } from '../core/actions.ts';
import type { ChartData } from '../core/chart.ts';
import { chartData, rowsAt, spanValue } from '../core/chart.ts';
import type { Clock } from '../core/clock.ts';
import { SEEDED, Hlc, clockOffset, setClockOffset, wallTime } from '../core/clock.ts';
import type { EngineLimits, MemoryEngine } from '../core/engine.ts';
import { loadEngine } from '../core/engine.ts';
import { imagesIn } from '../core/images.ts';
import { latestClock, sameRec } from '../core/merge.ts';
import type { Change, ChartConfig, FieldDef, FilterConfig, Rec } from '../core/model.ts';
import type { Cursor, SharedTable, SyncResponse } from '../core/protocol.ts';
import type { Published } from '../core/published.ts';
import { openPublished as publishedChanges } from '../core/published.ts';
import { lacking, nodeOf, redated, settled, takeShared } from '../core/replica.ts';
import type { Invitation, Role } from '../core/shared.ts';
import {
	isSharedBase,
	openedToGuests,
	ownClock,
	plainName,
	roleOf,
	sharedTableId
} from '../core/shared.ts';
import type { FormulaProblems, SqlRow, SqlValue } from '../core/sql.ts';
import {
	SLOW_FOR,
	errorText,
	formulaProblem,
	formulaTables,
	tablesRead,
	formulaValues,
	materializeTable,
	withoutFormulas
} from '../core/sql.ts';
import { CREATED, DELETED } from '../core/model.ts';
import { staying, takeBack } from '../core/untouched.ts';
import type { Step } from '../core/untouched.ts';
import { Workspace } from '../core/workspace.ts';
import { filteredRows } from '../views/grid.ts';
import { formulaHits } from '../views/rules.ts';
import { draftKeys, dropDraft, dropDrafts } from './drafts.ts';
import { HOME } from './paths.ts';
import { typedTables } from './typed.ts';
import { beforeChange, took, undidStep } from './events.ts';
import type { Decision, LocalDb } from './local.ts';
import {
	decisionKey,
	dropImages,
	eraseIfOrdered,
	forgetDecisions,
	handOver,
	isDecisionKey,
	openLocal,
	orderErase,
	readDecisions,
	readMeta,
	readShares,
	readWritten,
	requeueImages,
	save,
	shareKey,
	rewriteStoredOff
} from './local.ts';

export type Group = {
	id: number;
	label: string;
	by: 'user' | 'ai';
	inverse: Step[];
	// The assistant's action this step applied: its thread hears each undo and redo, open or not.
	action?: string;
	thread?: string;
};

type Time = { device: string; offset: number; since: Clock };

type Stacks = { undo: Group[]; redo: Group[] };

/** How much of a step was put back, the rest having changed since. */
export type Stepped = Group & { done: 'all' | 'some' | 'none' };

/** Tells the other tabs a transaction committed; each re-reads the store, so the store's commit order settles a race. */
type Written =
	{ ids: string[]; decided: Decision[]; replaced?: Rec[]; gone?: string[] } | 'restart';

/** A shared table, and how many of the edits made here never left. */
export type Unsent = { base: string; name: string; unsent: number };

/** What an answer took back: the tables no longer shared, those now only to read, the rows deleted under an edit made here, by title, and whether any other write was refused. */
export type TakenBack = {
	gone: Unsent[];
	readOnly: Unsent[];
	deleted: string[];
	unadded: string[];
	refused: boolean;
};

const HISTORY = 50;
const HISTORY_KEY = 'history';
// How far the device's clock is from the server's, and the newest clock of its last exchange.
const TIME_KEY = 'time';

// What waits for an answer, kept so the home opens with its line in place.
const INVITATIONS_KEY = 'invitations';
const SHARED_OUT_KEY = 'sharedOut';

const SAVE_RETRY_MS = 5000;

function decisionOf(group: Group, status: Decision['status']): Decision | undefined {
	return group.action === undefined || group.thread === undefined
		? undefined
		: { thread: group.thread, id: group.action, status };
}

function randomNode(): string {
	const bytes = new Uint8Array(6);
	crypto.getRandomValues(bytes);
	return [...bytes].map((byte) => (byte % 36).toString(36)).join('');
}

// A formula or a text written by someone else runs on this page's own thread: past these it shows as an error.
const TRIAL = { each: 500, total: 1_500, length: 200_000 };
const LIMITS = { ms: 2_000, length: 1_000_000 };
// One's own is tried over its rows only once the table failed, to find which formula did it.
const UNHURRIED = { each: Infinity, total: Infinity, length: 1_000_000_000 };
const OWN = '';
const GUESTS = 'guests';

function computedRows(
	engine: MemoryEngine,
	tableId: string,
	formulas: FieldDef[]
): Map<string, SqlRow> {
	const rows = engine.all(
		`select id, ${formulas.map((field) => field.id).join(', ')} from v_${tableId}`
	);

	return new Map(rows.map((row) => [String(row.id), row]));
}

class TorselApp {
	// Set by the directory, which imports this module.
	public tableNamed: (slug: string) => string | undefined = () => undefined;

	public readonly ws = new Workspace();
	public version = $state(0);
	public ready = $state(false);
	public pending = $state(0);
	public rowsAdded = $state(0);
	public history = $state.raw<Group[]>([]);
	public undone = $state.raw<Group[]>([]);
	public saveFailed = $state(false);
	public invitations = $state.raw<Invitation[]>([]);
	public sharedOut = $state.raw<string[]>([]);
	public onChange: (() => void) | null = null;
	public onSynced: (() => void) | null = null;
	public onUndo: ((group: Group) => void) | null = null;
	public onRedo: ((group: Group) => void) | null = null;
	public onDecided: ((decisions: Decision[]) => void) | null = null;
	public actor: Actor = { user: '', path: 'device' };

	private db: LocalDb | undefined;
	private hlc = new Hlc('local');
	private time: Time = { device: randomNode(), offset: 0, since: '' };
	private newEngine: ((strange?: EngineLimits) => MemoryEngine) | undefined;
	// One per shared table, under its base: a stranger's formula can name any table beside it. The account's own have one, and another for those a guest could write in.
	private readonly engines = new Map<string, MemoryEngine>();
	private loading: Promise<void> | undefined;
	private channel: BroadcastChannel | undefined;
	private readonly dirty = new Set<string>();
	// In memory but not on disk, each written as it stands by the next `persist`.
	private readonly unsaved = new Set<string>();
	private readonly unsavedMeta = new Map<string, unknown>();
	// Dropped from memory and not yet from the disk.
	private readonly gone = new Set<string>();
	// Versions overridden whatever their clocks: a tab still holding them must not merge them back.
	private replaced: Rec[] = [];
	// The newest write to carry each meta key: a failed older one must not bring its value back.
	private readonly carried = new Map<string, number>();
	private writes = 0;
	private retry: ReturnType<typeof setTimeout> | undefined;
	// The store was just emptied and the reload hasn't taken this page yet: any write would land in it.
	private leaving = false;
	private readonly built = new Map<
		string,
		{ engine: MemoryEngine; revision: number; tried?: boolean; stripped?: boolean }
	>();
	private readonly problems = new Map<string, FormulaProblems>();
	private readonly slow = new Map<string, number>();
	// Formula values known before SQLite loads, good only while the table stays at that revision.
	private readonly early = new Map<string, { revision: number; rows: Map<string, SqlRow> }>();
	// Chart data known before SQLite loads, by table and config, on the same terms.
	private readonly earlyCharts = new Map<
		string,
		{ revision: number; data: ChartData; spans: Record<string, number | null> }
	>();
	private seq = 0;

	public load(): Promise<void> {
		this.loading ??= this.open();
		return this.loading;
	}

	private async open(): Promise<void> {
		// Before the first read: a write committed after it still reaches this tab.
		this.channel = new BroadcastChannel('torsel-store');
		this.channel.onmessage = ({ data }: MessageEvent<Written>): void => {
			void this.load().then(() => this.follow(data));
		};

		// A tab still on the old version holds the upgrade back and only answers this.
		const db = await openLocal(undefined, () =>
			this.channel?.postMessage('restart' satisfies Written)
		);
		this.db = db;
		await eraseIfOrdered(db);
		await rewriteStoredOff(db);

		const time = await readMeta<Time>(db, TIME_KEY);
		if (time === undefined) {
			this.unsavedMeta.set(TIME_KEY, this.time);
		} else {
			this.time = time;
			setClockOffset(time.offset);
		}

		for (const stored of await db.getAll('records')) {
			this.ws.put(stored.rec);
			if (stored.dirty) {
				this.dirty.add(stored.id);
			}
		}

		this.wind();

		const saved = await readMeta<Stacks>(db, HISTORY_KEY);
		if (saved !== undefined) {
			this.adopt(saved);
		}

		this.invitations = (await readMeta<Invitation[]>(db, INVITATIONS_KEY)) ?? [];
		this.sharedOut = (await readMeta<string[]>(db, SHARED_OUT_KEY)) ?? [];

		this.newEngine = await loadEngine();
		this.ready = true;
		this.bump(false);
	}

	private wind(): void {
		// A node per tab: `merge` takes equal clocks for one write.
		this.hlc = new Hlc(nodeOf(this.time.device, randomNode()), wallTime, this.time.since);
		for (const rec of this.ws.records.values()) {
			this.hlc.observe(latestClock(rec));
		}
	}

	/** Takes the server's time from an answer to what was asked at `asked`, and dates what is unsent by it when `redate`. */
	public setTime(server: number, asked: number, redate: boolean): void {
		const answered = Date.now();
		const offset = Math.round(server - (asked + answered) / 2);
		const shift = offset - clockOffset();
		// No time from a server older than the app, or closer than the network can tell.
		if (!Number.isFinite(shift) || Math.abs(shift) <= Math.max(1000, answered - asked)) return;

		setClockOffset(offset);
		this.time = { ...this.time, offset };
		if (redate) {
			const { device, since } = this.time;
			for (const rec of this.dirtyRecords()) {
				this.ws.replace(redated(rec, { device, since, shift, now: wallTime() }));
				this.replaced.push(rec);
				this.unsaved.add(rec.id);
			}
		}
		this.wind();
		this.unsavedMeta.set(TIME_KEY, this.time);
		void this.persist();
		this.version += 1;
	}

	/**
	 * The landing's working tables: with no local database open, `persist` writes nothing and no
	 * sync starts. The page holding them must leave by a full navigation, or /app inherits the sample.
	 * Rows show at once; formulas and charts wait for SQLite, which loads once `engine` resolves.
	 */
	public openSample(
		build: (ws: Workspace, commit: (changes: Change[]) => void) => void,
		engine: Promise<void> = Promise.resolve()
	): Promise<void> {
		this.loading ??= (async () => {
			build(this.ws, (changes) => {
				for (const change of changes) {
					this.ws.stamp(change, this.hlc.tick());
				}
			});
			this.bump(false);
			await engine;
			this.newEngine = await loadEngine();
			this.ready = true;
			this.bump(false);
		})();
		return this.loading;
	}

	/** SQLite never loads here: the server's formula values and chart stay the early ones for good. */
	public openPublished(published: Published): void {
		this.actor = { user: '', path: 'device', readOnly: true };
		const { changes, computed } = publishedChanges(published);
		for (const change of changes) {
			this.ws.stamp(change, this.hlc.tick());
		}
		this.loading = Promise.resolve();
		const table = published.table.id;
		this.computedEarly(table, computed);
		const config = this.ws.view(published.view.id)?.config;
		if (published.chart !== null && config !== undefined) {
			const setup = chartSetup(this.ws.fields(table), config, this.ws.rows(table));
			this.chartEarly(table, setup, published.chart, published.spans);
		}
	}

	public get readOnly(): boolean {
		return this.actor.readOnly === true;
	}

	/** What the person would lose: the examples as they came are not it. */
	private countPending(): number {
		let count = 0;
		for (const id of this.dirty) {
			if (latestClock(this.ws.get(id)) !== SEEDED) count += 1;
		}
		return count;
	}

	private bump(changed = true): void {
		this.version += 1;
		this.pending = this.countPending();
		if (changed) {
			this.onChange?.();
		}
	}

	private readonly lookup = (id: string): Rec | undefined => this.ws.get(id);

	/** Whether this device may write `keys` of the record: the screens offer no edit `stamp` would drop. */
	public canWrite(target: Target, keys: string[]): boolean {
		return canWrite(this.lookup, this.actor, target, keys);
	}

	public canAddRows(tableId: string): boolean {
		return canAddRows(this.lookup, this.actor, tableId);
	}

	/** What its owner lets this account do in a table shared with it; null for one of its own. */
	public guest(tableId: string): Role | null {
		return roleOf(this.ws.get(this.ws.get(tableId)?.base ?? ''));
	}

	/** Whether this device may change the table itself: its name, fields and views. */
	public owns(tableId: string): boolean {
		return !this.readOnly && this.guest(tableId) === null;
	}

	/** Whether this device may write in the table's rows, but for the cells `lockedFields` names. */
	public edits(tableId: string): boolean {
		return !this.readOnly && this.guest(tableId) !== 'viewer';
	}

	public lockedFields(tableId: string): Set<string> {
		return new Set(
			this.ws
				.fields(tableId)
				.filter((field) => !canEditValues(this.lookup, this.actor, tableId, field.id))
				.map((field) => field.id)
		);
	}

	/** Stamps in order what the access check lets through; what takes it back, in the order to stamp it. */
	private stamp(changes: Step[]): { inverse: Step[]; left: boolean } {
		const inverse: Step[] = [];
		let left = false;
		const stays = staying((id) => this.ws.records.get(id), changes);

		for (const change of changes) {
			const kept = allowed(this.lookup, this.actor, change);
			if (kept === null) {
				continue;
			}
			if (kept.set[DELETED] === true && stays.has(kept.id)) {
				left = true;
				continue;
			}
			const back = takeBack(this.ws.records.get(kept.id), { ...kept, wrote: change.wrote });
			left ||= back.left;
			if (back.change === null) continue;
			const { set } = back.change;
			const seen = latestClock(this.ws.get(kept.id), Object.keys(set));
			const own = kept.kind === 'view' && isSharedBase(kept.base);
			const clock = this.hlc.tick(seen);
			const stamped = this.ws.stamp(back.change, own ? ownClock(clock) : clock);
			// A record brought back is taken away again only if nothing of it has changed since.
			const wrote = set[DELETED] === null ? stamped.rec.data : set;
			inverse.unshift({ ...stamped.inverse, wrote: { ...wrote } });
			this.unsaved.add(stamped.rec.id);
			if (!own) this.dirty.add(stamped.rec.id);
		}

		return { inverse, left };
	}

	/** Starts its transaction in the caller's task and never rejects: what fails goes back to wait for the next write. */
	private persist(): Promise<void> {
		clearTimeout(this.retry);
		this.retry = undefined;
		if (this.db === undefined || this.leaving) {
			return Promise.resolve();
		}

		const ids = [...this.unsaved].filter((id) => this.ws.get(id) !== undefined);
		const gone = [...this.gone].filter((id) => this.ws.get(id) === undefined);
		const meta = new Map(this.unsavedMeta);
		const attempt = (this.writes += 1);
		const replaced = this.replaced;
		this.replaced = [];
		this.unsaved.clear();
		this.gone.clear();
		this.unsavedMeta.clear();
		for (const key of meta.keys()) {
			this.carried.set(key, attempt);
		}

		const entries = ids.map((id) => ({
			id,
			rec: this.ws.get(id) as Rec,
			dirty: this.dirty.has(id)
		}));

		return save(this.db, entries, Object.fromEntries(meta), gone).then(
			() => {
				if (this.unsaved.size === 0 && this.unsavedMeta.size === 0) {
					this.saveFailed = false;
				}
				this.announce(ids, meta, replaced, gone);
			},
			() => {
				for (const id of ids) {
					this.unsaved.add(id);
				}
				for (const id of gone) {
					this.gone.add(id);
				}
				this.replaced.unshift(...replaced);
				for (const [key, value] of meta) {
					if (this.carried.get(key) === attempt) {
						this.unsavedMeta.set(key, value);
					}
				}
				this.saveFailed = true;
				this.retry ??= setTimeout(() => void this.persist(), SAVE_RETRY_MS);
			}
		);
	}

	public retrySave(): void {
		void this.persist();
	}

	private announce(
		ids: string[],
		meta: Map<string, unknown>,
		replaced: Rec[],
		gone: string[]
	): void {
		const decided = [...meta]
			.filter(([key]) => isDecisionKey(key))
			.map(([, value]) => value as Decision);
		if (ids.length > 0 || gone.length > 0 || decided.length > 0 || meta.has(HISTORY_KEY)) {
			this.channel?.postMessage({ ids, decided, replaced, gone } satisfies Written);
		}
	}

	/** The store as another tab just left it. Memory ahead of it, from a write that lost a race, goes back. */
	private async follow(written: Written): Promise<void> {
		if (written === 'restart') {
			this.leave();
			return;
		}

		const before = this.carried.get(HISTORY_KEY);
		const { entries, meta } = await readWritten<Stacks>(
			this.db as LocalDb,
			written.ids,
			HISTORY_KEY
		);

		this.forget(written.gone ?? []);
		const replaced = new Map(written.replaced?.map((old) => [old.id, old]));
		for (const { id, rec, dirty } of entries) {
			this.hlc.observe(latestClock(rec));
			const current = this.ws.get(id);
			const old = replaced.get(id);
			const shared = isSharedBase(rec.base);
			// A shared base carries no clock, and the owner's answer may lack a cell refused here.
			if (rec.kind === 'base' ? shared : shared && old !== undefined && sameRec(current, old)) {
				this.ws.replace(rec);
			} else if (current !== undefined && old !== undefined) {
				this.ws.replace(settled(current, old, rec));
			} else {
				this.ws.put(rec);
			}
			const same = sameRec(this.ws.get(id), rec);
			if (dirty) {
				this.dirty.add(id);
			} else if (same) {
				this.dirty.delete(id);
			}
			if (!same) {
				this.unsaved.add(id);
			}
		}

		// A history write of this tab since the read, or one waiting to retry, is newer than what the read saw.
		if (
			meta !== undefined &&
			before === this.carried.get(HISTORY_KEY) &&
			!this.unsavedMeta.has(HISTORY_KEY)
		) {
			this.adopt(meta);
		}
		if (this.unsaved.size > 0 && this.retry === undefined) {
			void this.persist();
		}
		this.bump(false);
		if (written.decided.length > 0) {
			// A row still held is newer than the message, which may have been overtaken on the way.
			const held = await this.decisions();
			this.onDecided?.(
				written.decided.map((sent) => held.find(({ id }) => id === sent.id) ?? sent)
			);
		}
	}

	private forget(ids: string[]): void {
		for (const id of ids) {
			this.ws.drop(id);
			this.dirty.delete(id);
			this.unsaved.delete(id);
			this.engines.get(id)?.close();
			this.engines.delete(id);
		}
	}

	private adopt(stacks: Stacks): void {
		this.history = stacks.undo;
		this.undone = stacks.redo;
		this.seq = Math.max(this.seq, ...[...stacks.undo, ...stacks.redo].map((group) => group.id));
	}

	private moved(decision?: Decision): void {
		this.unsavedMeta.set(HISTORY_KEY, { undo: this.history, redo: this.undone });
		if (decision !== undefined) {
			this.unsavedMeta.set(decisionKey(decision.id), decision);
		}
		void this.persist();
		this.bump();
	}

	/** Adds records no one made: stamped too early to win over any change of them, and in no undo. */
	public async plant(changes: Change[]): Promise<void> {
		for (const change of changes) {
			if (this.ws.get(change.id) !== undefined) continue;
			const { rec } = this.ws.stamp(change, SEEDED);
			this.unsaved.add(rec.id);
			this.dirty.add(rec.id);
		}
		const saved = this.persist();
		this.bump();
		await saved;
	}

	/** Writes what sorting out a store before its first answer takes, in no undo. */
	public async settleIn(changes: Change[]): Promise<void> {
		this.stamp(changes);
		const saved = this.persist();
		this.bump();
		await saved;
	}

	/** Forgets records the server was never sent, as though this device had not made them. */
	public async unplant(ids: string[]): Promise<void> {
		this.forget(ids);
		for (const id of ids) this.gone.add(id);
		const saved = this.persist();
		this.bump(false);
		await saved;
	}

	public apply(
		changes: Change[],
		label: string,
		by: Group['by'] = 'user',
		action?: { thread: string; id: string }
	): Group | null {
		const adds =
			by === 'user' &&
			changes.some((change) => change.kind === 'row' && this.ws.get(change.id) === undefined);
		const started = performance.now();
		if (by === 'user') beforeChange(changes, (id) => this.ws.get(id));
		const { inverse } = this.stamp(changes);
		if (inverse.length === 0) {
			return null;
		}
		if (adds) this.rowsAdded += 1;

		const group: Group = {
			id: (this.seq += 1),
			label,
			by,
			inverse,
			action: action?.id,
			thread: action?.thread
		};
		this.history = [...this.history.slice(1 - HISTORY), group];
		this.undone = [];
		this.moved(decisionOf(group, 'applied'));
		took('edit', performance.now() - started);

		return group;
	}

	/** Adds to a step what arrived after it, so one undo takes back both; false once it is gone. */
	public amend(id: number, changes: Change[]): boolean {
		if (!this.history.some((group) => group.id === id)) return false;
		const { inverse } = this.stamp(changes);
		if (inverse.length === 0) return false;
		this.history = this.history.map((group) =>
			group.id === id ? { ...group, inverse: [...inverse, ...group.inverse] } : group
		);
		this.moved();
		return true;
	}

	/** The step, undefined when there is none, null when the write gate took back all of it: the step goes. */
	public undo(id?: number): Stepped | null | undefined {
		const group =
			id === undefined ? this.history.at(-1) : this.history.find((item) => item.id === id);
		if (group === undefined) {
			return undefined;
		}

		const { inverse, left } = this.stamp(group.inverse);
		this.history = this.history.filter((item) => item.id !== group.id);
		if (inverse.length === 0 && group.inverse.length > 0) {
			this.moved();
			return left ? { ...group, done: 'none' } : null;
		}
		undidStep(group.id, group.inverse);
		this.undone = [...this.undone, { ...group, inverse }];
		this.moved(decisionOf(group, 'undone'));
		this.onUndo?.(group);

		return { ...group, done: left ? 'some' : 'all' };
	}

	public redo(id?: number): Stepped | null | undefined {
		const group =
			id === undefined ? this.undone.at(-1) : this.undone.find((item) => item.id === id);
		if (group === undefined) {
			return undefined;
		}

		const { inverse, left } = this.stamp(group.inverse);
		this.undone = this.undone.filter((item) => item.id !== group.id);
		if (inverse.length === 0 && group.inverse.length > 0) {
			this.moved();
			return left ? { ...group, done: 'none' } : null;
		}
		this.history = [...this.history, { ...group, inverse }];
		this.moved(decisionOf(group, 'applied'));
		this.onRedo?.(group);

		return { ...group, done: left ? 'some' : 'all' };
	}

	/** A decision that changes no record: with one, `apply`, `undo` and `redo` write it in the change's transaction. */
	public decide(decision: Decision): void {
		this.unsavedMeta.set(decisionKey(decision.id), decision);
		void this.persist();
	}

	/** Every decision still owed to the server, in any thread. */
	public async decisions(): Promise<Decision[]> {
		await this.load();
		const stored = await readDecisions(this.db as LocalDb);
		const held = new Map(stored.map((decision) => [decision.id, decision]));
		for (const [key, value] of this.unsavedMeta) {
			if (isDecisionKey(key)) {
				held.set((value as Decision).id, value as Decision);
			}
		}
		return [...held.values()];
	}

	public delivered(sent: Decision[]): Promise<void> {
		return forgetDecisions(this.db as LocalDb, sent);
	}

	public dirtyRecords(): Rec[] {
		const out: Rec[] = [];
		for (const id of this.dirty) {
			const rec = this.ws.get(id);
			if (rec !== undefined) {
				out.push(rec);
			}
		}
		return out;
	}

	/** Where the next sync picks up each table shared with the account, from the start for one not wholly here. */
	public async shares(): Promise<Record<string, Cursor>> {
		await this.load();
		const held = await readShares(this.db as LocalDb);
		return Object.fromEntries(
			Object.keys(held).map((base) => [
				base,
				this.ws.get(base) === undefined ? { watermark: 0 } : held[base]
			])
		);
	}

	/** Drops a table the server no longer shares: its records, images, drafts and undo steps. */
	private async leaveTable(base: string): Promise<Unsent | null> {
		this.unsavedMeta.set(shareKey(base), undefined);
		const table = sharedTableId(base);
		if (table === null || this.ws.get(base) === undefined) return null;

		const held = this.ws.baseRecords(base);
		const rows = held.filter((rec) => rec.kind === 'row' && this.dirty.has(rec.id));
		const name = this.nameOf(table);
		const ids = held.map((rec) => rec.id);
		this.forget(ids);
		for (const id of ids) this.gone.add(id);
		const others = (groups: Group[]): Group[] =>
			groups.flatMap((group) => {
				const inverse = group.inverse.filter((step) => step.base !== base);
				return inverse.length === group.inverse.length
					? [group]
					: inverse.length === 0
						? []
						: [{ ...group, inverse }];
			});
		this.history = others(this.history);
		this.undone = others(this.undone);
		this.unsavedMeta.set(HISTORY_KEY, { undo: this.history, redo: this.undone });
		draftKeys(`row.${table}.`).forEach(dropDraft);

		const kept = new Set([...this.ws.records.values()].flatMap(imagesIn).map((ref) => ref.id));
		const images = held.flatMap(imagesIn).map((ref) => ref.id);
		const unsentImages = await dropImages(
			this.db as LocalDb,
			base,
			images.filter((id) => !kept.has(id))
		);
		return { base, name, unsent: Math.max(rows.length, unsentImages) };
	}

	private nameOf(table: string): string {
		const name = this.ws.get(table)?.data.name;
		return typeof name === 'string' ? plainName(name) : '';
	}

	/** Of what the server refused: what a table now only to read lost, and the rows deleted since, whose `titles` were read before the answer. */
	private async takenBack(
		{ refused, shared = [] }: SyncResponse,
		sent: ReadonlyMap<string, Rec>,
		editable: ReadonlySet<string>,
		titles: ReadonlyMap<string, string>
	): Promise<Omit<TakenBack, 'gone'>> {
		const viewed = new Set(
			shared.filter(({ base }) => roleOf(base) === 'viewer').map(({ base }) => base.id)
		);
		const lost = new Map([...viewed].filter((id) => editable.has(id)).map((id) => [id, 0]));
		const deleted: string[] = [];
		const unadded: string[] = [];
		let other = false;
		for (const { id, keys } of refused) {
			const base = sent.get(id)?.base;
			// Gone with its table, which says so itself.
			if (base === undefined || (isSharedBase(base) && this.ws.get(base) === undefined)) continue;
			const title = titles.get(id);
			if (viewed.has(base)) lost.set(base, (lost.get(base) ?? 0) + 1);
			else if (title !== undefined && this.ws.live(id) === undefined) {
				(keys.includes(CREATED) ? unadded : deleted).push(title);
			} else other = true;
		}
		const readOnly: Unsent[] = [];
		for (const [base, rows] of lost) {
			const images = await dropImages(this.db as LocalDb, base, []);
			const name = this.nameOf(sharedTableId(base) ?? '');
			readOnly.push({ base, name, unsent: Math.max(rows, images) });
		}
		return { readOnly, deleted, unadded, refused: other };
	}

	private settleShared(shared: SharedTable[], sent: ReadonlyMap<string, Rec>): boolean {
		let changed = false;
		for (const item of shared) {
			for (const rec of item.changes?.records ?? []) this.hlc.observe(latestClock(rec));
			const taken = takeShared(this.ws, item, sent, this.dirty);
			if (taken === null || item.changes === undefined) continue;
			for (const id of taken.written) this.unsaved.add(id);
			this.replaced.push(...taken.replaced);
			changed ||= taken.written.length > 0;
			const { watermark, mark } = item.changes;
			this.unsavedMeta.set(shareKey(item.base.id), { watermark, mark } satisfies Cursor);
		}
		return changed;
	}

	/** `named` are the shared bases the request told the server of: one the answer leaves out is gone. */
	public async settle(
		pushed: Rec[],
		response: SyncResponse,
		named: string[] = []
	): Promise<TakenBack> {
		const { records: received, watermark, mark, whole } = response;
		const { shared = [], invitations = [], sharedOut = [] } = response;
		const editable = new Set(named.filter((base) => roleOf(this.ws.get(base)) === 'editor'));
		const titles = new Map(
			response.refused
				.filter(
					({ id }) => isSharedBase(this.ws.live(id)?.base) && this.ws.live(id)?.kind === 'row'
				)
				.map(({ id }) => [id, this.ws.rowTitle(id)])
		);
		const gone: Unsent[] = [];
		for (const base of named) {
			if (shared.some((item) => item.base.id === base)) continue;
			const left = await this.leaveTable(base);
			if (left !== null) gone.push(left);
		}

		// Each stays in `unsaved` until a write holds it: the next watermark passes it, and `put` won't report it again.
		for (const rec of pushed) {
			const current = this.ws.get(rec.id);
			if (current !== undefined && sameRec(current, rec)) {
				this.dirty.delete(rec.id);
				this.unsaved.add(rec.id);
			}
		}

		let changed = gone.length > 0;
		const sent = new Map(pushed.map((rec) => [rec.id, rec]));
		for (const rec of received) {
			this.hlc.observe(latestClock(rec));
			// The account's own record takes the place of one shared under its id.
			if (isSharedBase(this.ws.get(rec.id)?.base)) this.forget([rec.id]);
			const current = this.ws.get(rec.id);
			const push = sent.get(rec.id);
			if (current !== undefined && push !== undefined) {
				const next = settled(current, push, rec);
				if (!sameRec(current, next)) {
					this.ws.replace(next);
					this.replaced.push(current);
					changed = true;
					this.unsaved.add(rec.id);
				}
			} else if (this.ws.put(rec)) {
				changed = true;
				this.unsaved.add(rec.id);
			}
		}

		changed = this.settleShared(shared, sent) || changed;
		const taken = await this.takenBack(response, sent, editable, titles);

		if (JSON.stringify(invitations) !== JSON.stringify(this.invitations)) {
			this.invitations = invitations;
			this.unsavedMeta.set(INVITATIONS_KEY, invitations);
		}
		if (JSON.stringify(sharedOut) !== JSON.stringify(this.sharedOut)) {
			this.sharedOut = sharedOut;
			this.unsavedMeta.set(SHARED_OUT_KEY, sharedOut);
		}

		if (whole) {
			for (const id of lacking(this.ws, pushed, received)) {
				this.dirty.add(id);
				this.unsaved.add(id);
			}
			const refs = [...this.ws.records.values()].flatMap((rec) =>
				isSharedBase(rec.base) ? [] : imagesIn(rec).map((ref) => ({ base: rec.base, ref }))
			);
			await requeueImages(this.db as LocalDb, refs, new Set(whole.images));
		}

		this.time = { ...this.time, since: this.hlc.last() };
		this.unsavedMeta.set(TIME_KEY, this.time);
		this.unsavedMeta.set('cursor', { watermark, mark } satisfies Cursor);
		// In the same write: one of its own would retry a failed save and hide the warning.
		this.unsavedMeta.set('syncedAt', Date.now());
		const saved = this.persist();
		this.version += changed ? 1 : 0;
		this.pending = this.countPending();
		await saved;
		return { gone, ...taken };
	}

	/** The device's store, once open; none behind the landing's sample tables. */
	public async store(): Promise<LocalDb | undefined> {
		await this.load();
		return this.db;
	}

	public async meta<T>(key: string): Promise<T | undefined> {
		await this.load();
		const stored = await readMeta<T>(this.db as LocalDb, key);
		// After the read: a failing write in flight hands its value back before the read resolves.
		return this.unsavedMeta.has(key) ? (this.unsavedMeta.get(key) as T) : stored;
	}

	public async setMeta(key: string, value: unknown): Promise<void> {
		await this.load();
		this.unsavedMeta.set(key, value);
		await this.persist();
	}

	public async reset(drop: string[] = []): Promise<void> {
		orderErase(drop);
		await this.load();
		await eraseIfOrdered(this.db as LocalDb);
		this.restart();
	}

	/** Drops every local record for another account, unless one still has to reach the server or the disk. */
	public async handOver(owner: string): Promise<boolean> {
		await this.load();
		const typed = typedTables(this.ws).length > 0;
		if (this.saveFailed || typed || !(await handOver(this.db as LocalDb, owner))) {
			return false;
		}
		dropDrafts();
		this.restart();
		return true;
	}

	private restart(): void {
		this.channel?.postMessage('restart' satisfies Written);
		this.leave();
	}

	private leave(): void {
		this.leaving = true;
		const slug = /^\/app\/t\/([^/]+)/u.exec(location.pathname)?.[1];
		const emptied = slug !== undefined && this.tableNamed(decodeURIComponent(slug)) !== undefined;
		this.ws.records.clear();
		dropDrafts();
		// A table just emptied out of this device is not one to come back to.
		if (emptied) window.location.replace(HOME);
		else window.location.reload();
	}

	/** The engine for formulas on this table that read `tables` besides. */
	private engineOf(ws: Workspace, tableId: string, tables: Iterable<string>): MemoryEngine {
		const base = ws.get(tableId)?.base;
		const guests = [tableId, ...tables].some((id) => openedToGuests(ws.get(id)));
		const key = isSharedBase(base) ? base : guests ? GUESTS : OWN;
		let engine = this.engines.get(key);
		if (engine === undefined) {
			engine = (this.newEngine as NonNullable<typeof this.newEngine>)(
				key === OWN ? undefined : LIMITS
			);
			this.engines.set(key, engine);
		}
		return engine;
	}

	private built_(tableId: string): MemoryEngine {
		const tables = formulaTables(this.ws, tableId);
		const engine = this.engineOf(this.ws, tableId, tables);
		const revision = Math.max(...[tableId, ...tables].map((id) => this.ws.revision(id)));
		const built = this.built.get(tableId);
		if (built?.engine !== engine || built.revision !== revision) {
			this.built.set(tableId, { engine, revision });
			try {
				this.problems.set(tableId, this.materialized(engine, this.ws, tableId));
			} catch (error) {
				this.problems.set(tableId, this.everyFormula(tableId, error));
			}
		}
		return engine;
	}

	/** The engine a formula not yet on the table runs in: it may read a table none of the others does. */
	private engineFor(tableId: string, stored: string): MemoryEngine {
		const engine = this.built_(tableId);
		return this.isOwn(engine)
			? this.engineOf(this.ws, tableId, tablesRead(this.ws, tableId, stored))
			: engine;
	}

	private isOwn(engine: MemoryEngine): boolean {
		return this.engines.get(OWN) === engine;
	}

	private materialized(
		engine: MemoryEngine,
		ws: Workspace,
		tableId: string,
		failed = false
	): FormulaProblems {
		const limits = this.isOwn(engine) ? (failed ? UNHURRIED : undefined) : TRIAL;
		return materializeTable(engine, ws, tableId, limits && { ...limits, slow: this.slow });
	}

	private everyFormula(tableId: string, error: unknown): FormulaProblems {
		const formulas = this.ws.fields(tableId).filter((field) => field.type === 'formula');
		return new Map(formulas.map((field) => [field.id, errorText(error)]));
	}

	/** Reads the table's SQL copy; a formula that passed its trial and fails here takes every formula of the table out, and what can't be read is `none`. */
	private read<T>(tableId: string, none: T, run: (engine: MemoryEngine) => T): T {
		const engine = this.built_(tableId);
		try {
			return run(engine);
		} catch (error) {
			const problems = this.everyFormula(tableId, error);
			if (problems.size === 0) return none;
			const built = this.built.get(tableId);
			if (built !== undefined && !built.tried && this.isOwn(engine)) {
				built.tried = true;
				try {
					this.problems.set(tableId, this.materialized(engine, this.ws, tableId, true));
					queueMicrotask(() => this.bump(false));
					return this.read(tableId, none, run);
				} catch {
					// SQLite refuses the view itself: take the formulas out below.
				}
			}
			// Once per build: a failure no formula caused would redraw, and fail, for ever.
			if (built !== undefined && !built.stripped) {
				built.stripped = true;
				this.problems.set(tableId, problems);
				queueMicrotask(() => this.bump(false));
			}
		}
		try {
			withoutFormulas(engine, this.ws, tableId);
			return run(engine);
		} catch {
			return none;
		}
	}

	public formulaProblems(tableId: string): FormulaProblems {
		if (!this.ready || !this.ws.fields(tableId).some((field) => field.type === 'formula')) {
			return new Map();
		}
		this.built_(tableId);
		return this.problems.get(tableId) ?? new Map();
	}

	/** Each row's computed values, by row id then field id. */
	public computed(tableId: string): Map<string, SqlRow> {
		const formulas = this.ws.fields(tableId).filter((field) => field.type === 'formula');
		if (formulas.length === 0) {
			return new Map();
		}
		if (!this.ready) {
			const early = this.early.get(tableId);
			return early?.revision === this.ws.revision(tableId) ? early.rows : new Map();
		}

		return this.read(tableId, new Map(), (engine) => computedRows(engine, tableId, formulas));
	}

	/** Shows these formula values until SQLite loads, unless the table changes first. */
	public computedEarly(tableId: string, rows: Map<string, SqlRow>): void {
		this.early.set(tableId, { revision: this.ws.revision(tableId), rows });
		this.bump(false);
	}

	public chart(tableId: string, config: ChartConfig & FilterConfig): ChartData | null {
		if (!this.ready) {
			const early = this.earlyCharts.get(`${tableId} ${JSON.stringify(config)}`);
			return early?.revision === this.ws.revision(tableId) ? early.data : null;
		}
		const kept = this.kept(tableId, config);
		return this.read(tableId, null, (engine) => chartData(engine, this.ws, tableId, config, kept));
	}

	/** The calculation of a chart over a range of days, null before SQLite loads. */
	public chartSpan(
		tableId: string,
		config: ChartConfig & FilterConfig,
		from: string,
		to: string
	): number | null {
		if (!this.ready) {
			const early = this.earlyCharts.get(`${tableId} ${JSON.stringify(config)}`);
			return early?.spans[`${from} ${to}`] ?? null;
		}
		const kept = this.kept(tableId, config);
		return this.read(tableId, null, (engine) =>
			spanValue(engine, this.ws, tableId, config, from, to, kept)
		);
	}

	public chartRows(tableId: string, config: ChartConfig & FilterConfig, x: string): string[] {
		if (!this.ready) return [];
		const kept = this.kept(tableId, config);
		return this.read(tableId, [], (engine) => rowsAt(engine, this.ws, tableId, config, x, kept));
	}

	/** The ids the filters keep, null without any filter. */
	public kept(tableId: string, config: FilterConfig): string[] | null {
		if ((config.filters ?? []).length === 0) return null;
		return filteredRows(
			this.ws,
			tableId,
			config,
			this.computed(tableId),
			formulaHits((stored) => this.formulaPreview(tableId, stored))
		).map((row) => row.id);
	}

	/** Shows this chart until SQLite loads, unless the table changes first. */
	public chartEarly(
		tableId: string,
		config: ChartConfig,
		data: ChartData,
		spans: Record<string, number | null> = {}
	): void {
		this.earlyCharts.set(`${tableId} ${JSON.stringify(config)}`, {
			revision: this.ws.revision(tableId),
			data,
			spans
		});
		this.bump(false);
	}

	public checkFormula(tableId: string, stored: string): string | null {
		return this.ready
			? formulaProblem(this.engineFor(tableId, stored), this.ws, tableId, stored)
			: null;
	}

	public formulaPreview(tableId: string, stored: string): Map<string, SqlValue> {
		const key = `${tableId} ${stored}`;
		if (!this.ready || (this.slow.get(key) ?? 0) > Date.now()) return new Map();
		const engine = this.engineFor(tableId, stored);
		const values = (): Map<string, SqlValue> => formulaValues(engine, this.ws, tableId, stored);
		if (this.isOwn(engine)) return values();
		try {
			return engine.within({ ms: TRIAL.each, length: TRIAL.length }, values);
		} catch {
			this.slow.set(key, Date.now() + SLOW_FOR);
			return new Map();
		}
	}

	public sql(tableId: string, sql: string): SqlRow[] {
		return this.ready ? this.built_(tableId).all(sql) : [];
	}
}

export const app = new TorselApp();
