import { fillOf } from './autofill.ts';
import type { Clock } from './clock.ts';
import { isSqlName } from './ids.ts';
import { impliedLookup } from './implied.ts';
import { lookupOf } from './lookup.ts';
import { merge, sameRec } from './merge.ts';
import { changedParts, compositeOf, withParts } from './parts.ts';
import type {
	BaseDef,
	Change,
	Choice,
	FieldDef,
	FieldType,
	Rec,
	TableDef,
	Value,
	ViewConfig,
	ViewDef,
	ViewType
} from './model.ts';
import {
	CREATED,
	DATE_STYLES,
	DELETED,
	FIELD_TYPES,
	RESULT_TYPES,
	VIEW_TYPES,
	isDeleted
} from './model.ts';
import { isSharedBase, roleOf } from './shared.ts';

function text(value: Value | undefined, fallback: string): string {
	return typeof value === 'string' ? value : fallback;
}

function num(value: Value | undefined, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function nullableText(value: Value | undefined): string | null {
	return typeof value === 'string' && value !== '' ? value : null;
}

function choicesOf(value: Value | undefined): Choice[] {
	if (!Array.isArray(value)) {
		return [];
	}

	const out: Choice[] = [];
	for (const item of value) {
		if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
			const name = item.name;
			if (typeof name === 'string' && name !== '' && !out.some((one) => one.name === name)) {
				out.push({ name, color: typeof item.color === 'string' ? item.color : null });
			}
		}
	}

	return out;
}

function decimalsOf(value: Value | undefined): number | null {
	return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6
		? value
		: null;
}

function oneOf<T extends string>(list: readonly T[], value: Value | undefined): T | null {
	return (list as readonly Value[]).includes(value ?? null) ? (value as T) : null;
}

function fieldType(value: Value | undefined): FieldType {
	return (FIELD_TYPES as readonly Value[]).includes(value ?? null) ? (value as FieldType) : 'text';
}

function viewType(value: Value | undefined): ViewType {
	return (VIEW_TYPES as readonly Value[]).includes(value ?? null) ? (value as ViewType) : 'grid';
}

function configOf(value: Value | undefined): ViewConfig {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as ViewConfig)
		: {};
}

function byOrder<T extends { order: number; name: string }>(a: T, b: T): number {
	return a.order - b.order || a.name.localeCompare(b.name);
}

export function baseDef(rec: Rec): BaseDef {
	return {
		id: rec.id,
		name: text(rec.data.name, ''),
		order: num(rec.data.order, 0),
		role: isSharedBase(rec.id) ? (roleOf(rec) ?? 'viewer') : null
	};
}

/** The base a table is shown in: the one it was moved to, else the one holding its records. */
export function spaceOf(rec: Rec, get: (id: string) => Rec | undefined): string {
	const moved = rec.data.space;
	// A shared table's copy may carry its owner's key, which can name a base of the guest's.
	return typeof moved === 'string' && !isSharedBase(rec.base) && get(moved)?.kind === 'base'
		? moved
		: rec.base;
}

/** Whether a space was deleted without seeing this table in it: they crossed between devices, and it shows elsewhere. */
export function leftOut(space: Rec, table: Rec): boolean {
	if (!isDeleted(space) || !Array.isArray(space.data.held)) return false;
	// One deleted before its space stays with it: undoing a creation takes them one by one.
	if (isDeleted(table) && table.clocks[DELETED] <= space.clocks[DELETED]) return false;
	return !space.data.held.includes(table.id);
}

export function tableDef(rec: Rec, space = rec.base): TableDef {
	return {
		id: rec.id,
		base: rec.base,
		space,
		name: text(rec.data.name, ''),
		order: num(rec.data.order, 0)
	};
}

export function fieldDef(rec: Rec): FieldDef {
	return {
		id: rec.id,
		base: rec.base,
		table: rec.parent,
		name: text(rec.data.name, ''),
		type: fieldType(rec.data.type),
		order: num(rec.data.order, 0),
		choices: choicesOf(rec.data.choices),
		target: nullableText(rec.data.target),
		expr: nullableText(rec.data.expr),
		description: nullableText(rec.data.description),
		step: typeof rec.data.step === 'number' && rec.data.step > 0 ? rec.data.step : null,
		decimals: decimalsOf(rec.data.decimals),
		grouping: rec.data.grouping !== false,
		unit: nullableText(rec.data.unit),
		currency: nullableText(rec.data.currency),
		min: typeof rec.data.min === 'number' ? rec.data.min : null,
		max: typeof rec.data.max === 'number' ? rec.data.max : null,
		seconds: rec.data.seconds === true,
		dateStyle: oneOf(DATE_STYLES, rec.data.dateStyle),
		result: oneOf(RESULT_TYPES, rec.data.result),
		auto: rec.data.auto === true,
		fill: fillOf(rec.data.fill),
		lookup: fieldType(rec.data.type) === 'text' ? lookupOf(rec.data.lookup) : null
	};
}

export function viewDef(rec: Rec): ViewDef {
	return {
		id: rec.id,
		base: rec.base,
		table: rec.parent,
		name: text(rec.data.name, ''),
		type: viewType(rec.data.type),
		order: num(rec.data.order, 0),
		config: configOf(rec.data.config)
	};
}

export function createdAt(rec: Rec): number {
	return num(rec.data[CREATED], 0);
}

export type Stamped = { rec: Rec; inverse: Change };

export class Workspace {
	public readonly records = new Map<string, Rec>();

	private readonly children = new Map<string, Set<string>>();
	private readonly inBase = new Map<string, Set<string>>();
	private readonly revisions = new Map<string, number>();
	private changes = 0;
	private fieldChanges = 0;

	public get(id: string): Rec | undefined {
		return this.records.get(id);
	}

	public live(id: string): Rec | undefined {
		const rec = this.records.get(id);
		return rec === undefined || isDeleted(rec) ? undefined : rec;
	}

	private index(rec: Rec): void {
		const family = `${rec.parent}/${rec.kind}`;
		let siblings = this.children.get(family);
		if (siblings === undefined) {
			siblings = new Set();
			this.children.set(family, siblings);
		}
		siblings.add(rec.id);

		let members = this.inBase.get(rec.base);
		if (members === undefined) {
			members = new Set();
			this.inBase.set(rec.base, members);
		}
		members.add(rec.id);
	}

	/** Merges a record in; true when that changed what this workspace holds. */
	public put(incoming: Rec): boolean {
		const existing = this.records.get(incoming.id);
		const merged = merge(existing, incoming);

		if (existing !== undefined && sameRec(existing, merged)) {
			return false;
		}

		this.records.set(merged.id, merged);
		if (existing === undefined) {
			this.index(merged);
		}
		this.touch(merged);

		return true;
	}

	private touch(rec: Rec): void {
		if (rec.kind === 'field') this.fieldChanges += 1;
		if (rec.kind === 'row' || rec.kind === 'field') {
			this.revisions.set(rec.parent, (this.changes += 1));
		}
	}

	/** Puts a record in place of the one held, whichever clocks are newer. */
	public replace(rec: Rec): void {
		this.drop(rec.id);
		this.put(rec);
	}

	public drop(id: string): void {
		const rec = this.records.get(id);
		if (rec === undefined) return;
		this.records.delete(id);
		this.children.get(`${rec.parent}/${rec.kind}`)?.delete(id);
		this.inBase.get(rec.base)?.delete(id);
		this.touch(rec);
	}

	/** Moves whenever a row or a field of the table changes: what its SQL copy is built from. */
	public revision(tableId: string): number {
		return this.revisions.get(tableId) ?? 0;
	}

	/** Moves whenever a field of any table changes. */
	public fieldsRevision(): number {
		return this.fieldChanges;
	}

	public stamp(change: Change, clock: Clock): Stamped {
		const existing = this.records.get(change.id);
		const previous: Record<string, Value> = {};

		if (existing === undefined) {
			previous[DELETED] = true;
			// Undoing a space's creation takes nothing with it that came from elsewhere, and stays undone.
			if (change.kind === 'base') Object.assign(previous, { held: [], undone: true });
		} else {
			for (const key of Object.keys(change.set)) {
				previous[key] = existing.data[key] ?? null;
			}
		}

		const data = { ...change.set };
		const clocks: Record<string, Clock> = {};
		let moved: string[] | undefined;
		for (const [key, value] of Object.entries(change.set)) {
			let parts: ReturnType<typeof changedParts> = null;
			if (key === compositeOf(change.kind)) {
				const before = existing?.data[key];
				if (change.parts !== undefined) {
					data[key] = withParts(key, before, value, change.parts);
				}
				parts = changedParts(key, before, data[key]);
			}
			if (parts !== null) {
				data[key] = parts.value;
				moved = parts.keys.map((part) => part.slice(key.length + 1));
			}
			for (const dated of parts?.keys ?? [key]) clocks[dated] = clock;
		}

		this.put({
			id: change.id,
			kind: change.kind,
			base: change.base,
			parent: change.parent,
			data,
			clocks
		});

		return {
			rec: this.records.get(change.id) as Rec,
			inverse: {
				id: change.id,
				kind: change.kind,
				base: change.base,
				parent: change.parent,
				set: previous,
				...(moved !== undefined && { parts: moved })
			}
		};
	}

	private liveChildren(parent: string, kind: Rec['kind']): Rec[] {
		const out: Rec[] = [];

		for (const id of this.children.get(`${parent}/${kind}`) ?? []) {
			const rec = this.records.get(id);
			if (rec !== undefined && !isDeleted(rec)) {
				out.push(rec);
			}
		}

		return out;
	}

	/** Deleted ones included: what a name once held stays held. */
	public everChildren(parent: string, kind: Rec['kind']): Rec[] {
		const out: Rec[] = [];

		for (const id of this.children.get(`${parent}/${kind}`) ?? []) {
			const rec = this.records.get(id);
			if (rec !== undefined) {
				out.push(rec);
			}
		}

		return out;
	}

	public bases(): BaseDef[] {
		return this.everyBase().filter((base) => base.role === null);
	}

	/** One base for each table someone shares with the account, named after its owner. */
	public sharedBases(): BaseDef[] {
		return this.everyBase().filter((base) => base.role !== null);
	}

	public everyBase(): BaseDef[] {
		return this.liveChildren('', 'base')
			.map(baseDef)
			.sort(
				(a, b) =>
					Number(a.role !== null) - Number(b.role !== null) ||
					byOrder(a, b) ||
					a.id.localeCompare(b.id)
			);
	}

	public tables(spaceId: string): TableDef[] {
		return this.everTables(spaceId)
			.filter((rec) => !isDeleted(rec) && isSqlName(rec.id))
			.map((rec) => tableDef(rec, spaceId))
			.sort(byOrder);
	}

	/** Every table record shown in a space, deleted ones included. */
	public everTables(spaceId: string): Rec[] {
		const homes = new Set([spaceId, ...(this.children.get('/base') ?? [])]);
		return [...homes].flatMap((home) =>
			this.everChildren(home, 'table').filter((rec) => this.spaceOf(rec) === spaceId)
		);
	}

	public spaceOf(table: Rec): string {
		const space = spaceOf(table, (id) => this.records.get(id));
		const held = this.records.get(space);
		if (held === undefined || !leftOut(held, table)) return space;
		return this.live(table.base) !== undefined ? table.base : (this.bases()[0]?.id ?? space);
	}

	/** The tables a link or a formula in this space can name, its own first: a shared table only itself. */
	public reach(spaceId: string): TableDef[] {
		const others = isSharedBase(spaceId) ? [] : this.bases().map((base) => base.id);
		return [...new Set([spaceId, ...others])].flatMap((id) => this.tables(id));
	}

	/** The account's own bases, tables and fields, tombstones included: all of it but what tables hold. */
	public shape(): Rec[] {
		return [...this.records.values()].filter(
			(rec) =>
				(rec.kind === 'base' || rec.kind === 'table' || rec.kind === 'field') &&
				!isSharedBase(rec.base)
		);
	}

	public fields(tableId: string): FieldDef[] {
		return this.liveChildren(tableId, 'field')
			.filter((rec) => isSqlName(rec.id))
			.map((rec) => this.withImplied(rec))
			.sort(byOrder);
	}

	private withImplied(rec: Rec): FieldDef {
		const def = fieldDef(rec);
		if (def.type === 'text') def.lookup ??= impliedLookup(this, rec);
		return def;
	}

	public views(tableId: string): ViewDef[] {
		return this.liveChildren(tableId, 'view').map(viewDef).sort(byOrder);
	}

	public rows(tableId: string): Rec[] {
		return this.liveChildren(tableId, 'row').sort(
			(a, b) => createdAt(a) - createdAt(b) || a.id.localeCompare(b.id)
		);
	}

	public base(id: string): BaseDef | undefined {
		const rec = this.live(id);
		return rec?.kind === 'base' ? baseDef(rec) : undefined;
	}

	public table(id: string): TableDef | undefined {
		const rec = isSqlName(id) ? this.live(id) : undefined;
		if (rec?.kind !== 'table') return undefined;
		const space = this.spaceOf(rec);
		return this.base(space) === undefined ? undefined : tableDef(rec, space);
	}

	public field(id: string): FieldDef | undefined {
		const rec = isSqlName(id) ? this.live(id) : undefined;
		return rec?.kind === 'field' ? this.withImplied(rec) : undefined;
	}

	public view(id: string): ViewDef | undefined {
		const rec = this.live(id);
		return rec?.kind === 'view' ? viewDef(rec) : undefined;
	}

	/** Every record of a base, tombstones included: what a replica needs to hold. */
	public baseRecords(baseId: string): Rec[] {
		const out: Rec[] = [];

		for (const id of this.inBase.get(baseId) ?? []) {
			const rec = this.records.get(id);
			if (rec !== undefined) {
				out.push(rec);
			}
		}

		return out;
	}

	/** The field a row is named by: the first text field, else the first field. */
	public primaryField(tableId: string): FieldDef | undefined {
		const fields = this.fields(tableId);
		return fields.find((field) => field.type === 'text') ?? fields[0];
	}

	public rowTitle(rowId: string): string {
		const row = this.live(rowId);
		if (row === undefined) {
			return '';
		}
		const primary = this.primaryField(row.parent);
		const value = primary === undefined ? undefined : row.data[primary.id];
		return value === undefined || value === null ? '' : String(value);
	}

	public nextOrder(parent: string, kind: Rec['kind']): number {
		let max = -1;

		const siblings =
			kind === 'table'
				? this.tables(parent).map((table) => this.records.get(table.id) as Rec)
				: this.liveChildren(parent, kind);
		for (const rec of siblings) {
			const order = rec.data.order;
			if (typeof order === 'number' && order > max) {
				max = order;
			}
		}

		return max + 1;
	}
}
