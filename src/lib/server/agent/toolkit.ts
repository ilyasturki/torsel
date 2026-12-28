import { isDeepStrictEqual } from 'node:util';

import { canFill, promptToStored } from '../../core/autofill.ts';
import { changedParts, compositeOf } from '../../core/parts.ts';
import { nearby } from '../../core/implied.ts';
import type { ProviderId, LookupSpec } from '../../core/lookup.ts';
import {
	LOOKUP_OUTPUTS,
	LOOKUP_PROVIDERS,
	NO_LOOKUP,
	NEAR,
	fits,
	isConnector,
	tableLanguage
} from '../../core/lookup.ts';
import { z } from 'zod';

import { assistant as words } from '../../i18n/assistant.ts';
import fieldCatalog, {
	fields as fieldWords,
	formulaProblem as formulaText
} from '../../i18n/fields.ts';
import { names } from '../../i18n/names.ts';

import type { Actor } from '../../core/access.ts';
import { PATH, SOURCE as MARK, allowed, hasPath, lockedKeys } from '../../core/access.ts';
import type { FieldSpec } from '../../core/actions.ts';
import {
	addField,
	chartPatch,
	chartSetup,
	createBase,
	createTable,
	createView,
	defaultMatch,
	defaultViews,
	deleteRecords,
	entryFields,
	formulasSaying,
	homeBase,
	insertRows,
	moveTable,
	reorder,
	respellChoices,
	shifted,
	updateRecord,
	updateRow
} from '../../core/actions.ts';
import { restoreChanges } from '../../core/backup.ts';
import { appendRows, guessColumns, guessTargets, importTable } from '../../core/csv.ts';
import {
	duplicateField,
	duplicateRows,
	duplicateTable,
	duplicateView
} from '../../core/duplicate.ts';
import type { ColorRule, Condition, Total } from '../../core/conditions.ts';
import {
	OPS,
	RELATIVE_DAYS,
	TOTALS,
	arity,
	daySpan,
	kindOf,
	opsFor,
	totalsFor
} from '../../core/conditions.ts';
import { sameValue } from '../../core/entry.ts';
import { defaultSource } from '../../core/options.ts';
import type { Role } from '../../core/shared.ts';
import { ROLES } from '../../core/shared.ts';
import { REGISTERED } from '../../core/functions.ts';
import {
	BARE_AGGREGATE,
	FormulaError,
	namesIn,
	scopeOf,
	toDisplay,
	toStored
} from '../../core/formula.ts';
import type {
	ChoiceSource,
	BaseDef,
	Change,
	Choice,
	FieldDef,
	FormatKey,
	Rec,
	TableDef,
	Value,
	ViewConfig,
	ViewDef
} from '../../core/model.ts';
import {
	CREATED,
	DATE_STYLES,
	DELETED,
	FIELD_TYPES,
	FORMAT_OF,
	RESULT_TYPES,
	VIEW_TYPES,
	hasChoices,
	isDated,
	sortsOf
} from '../../core/model.ts';
import {
	lookalikes,
	matchChoice,
	matchName,
	nameTaken,
	numberedName,
	sameName
} from '../../core/names.ts';
import type { ImageRef, ImageType } from '../../core/images.ts';
import {
	IMAGE_TYPES,
	MAX_IMAGES,
	MAX_IMAGE_BYTES,
	imagesOf,
	imagesValue,
	isImageId,
	isImageSource
} from '../../core/images.ts';
import { imageLinksOf, retypeField } from '../../core/retype.ts';
import { sourceMark } from '../../core/source.ts';
import type { SqlValue } from '../../core/sql.ts';
import { computeRecords } from '../../core/sql.ts';
import { MAX_CELL, cellLength, coerce, parseCheck, ratingScale } from '../../core/values.ts';
import type { CardAsk, Effect } from '../../core/thread.ts';
import { Workspace } from '../../core/workspace.ts';
import { DATA_COLORS, isDataColor, nextChoice } from '../../ui/colors.ts';
import type { ImageHost } from '../images/host.ts';
import { MAX_QUERY, details, overLookupLimit, suggest } from '../lookup/index.ts';
import type { IngestProblem } from '../images/ingest.ts';
import { IngestFailed, ingestAll } from '../images/ingest.ts';
import { Unreadable, shownImage } from '../images/normalize.ts';
import type { SqlResult, SqlTask } from '../sql/jobs.ts';
import { SQL_LIMITS, SqlRefusal, sqlPool } from '../sql/pool.ts';
import type { Sheet } from './files.ts';
import type { Address } from './outbound.ts';
import type { Doing } from './judge.ts';
import { askToReach } from './outbound.ts';
import type { SourceHost } from './source-tools.ts';
import { Hlc } from '../../core/clock.ts';
import { sourceTools } from './source-tools.ts';
import { connectorTools } from './connector-tools.ts';
import type { ConnectorHost } from './connector-tools.ts';
import { pageTools } from './page-tools.ts';
import type { PageHost } from './page-tools.ts';
import { parseNumber, todayIso } from '../../core/values.ts';
import { personNow } from '../zone.ts';
import type { History } from './undo.ts';
import { UNDONE, revert } from './undo.ts';
import type { Link } from './written.ts';
import { WRITTEN, written } from './written.ts';

// `applied`: the server already wrote these changes (a linked table); the action only shows and undoes them.
export type Action = {
	summary: string;
	changes: Change[];
	applied?: boolean;
	// The change this one takes back.
	undoes?: string;
	// What the person is asked on the card: nothing is done until they answer.
	connection?: CardAsk;
};

export type ToolContext = {
	ws: Workspace;
	actor: Actor;
	commit(action: Action): void;
	// Tells the addresses the server may call: a model can be talked into putting the person's data in one.
	// Read once for all those of a call, a column of links being hundreds.
	reach(): (address: Address) => boolean;
	// Among addresses the person neither gave nor accepted, those the server lets through on its own;
	// null when it could not tell yet, and the whole call is to run again. Absent, none.
	clear?(doing: Doing, urls: string[]): Promise<Set<string> | null>;
	// Whether a card the person can still see already asks about all these addresses.
	asked?(urls: string[]): boolean;
	// What the app shows for the person; absent where there is no screen, as over MCP.
	show?(effect: Effect): void;
	// Tables created through this context, so in this turn.
	made?: Set<string>;
	sheet?(file: string): Sheet | null;
	sources?: SourceHost;
	connectors?: ConnectorHost;
	// Absent over MCP, whose clients open pages themselves.
	pages?: PageHost;
	images?: ImageHost;
	// Given to a client outside the app: every write then answers with a link and the rows.
	link?: Link;
	history?: History;
	// A one-time address a client uploads a photo to.
	upload?(baseId: string, type: ImageType, size: number): { url: string; seconds: number };
	attach?(image: { type: string; data: Buffer }): void;
};

// `screen` tools act on what the person sees, `write` tools change records.
export type ToolKind = 'read' | 'write' | 'screen';

export type ToolResult = Record<string, unknown>;

export type Tool = {
	name: string;
	title: string;
	description: string;
	input: z.ZodObject;
	output: z.ZodObject;
	kind: ToolKind;
	/** It may overwrite or remove what is there, rather than only add. */
	destructive: boolean;
	/** A second call with the same input changes nothing more. */
	idempotent: boolean;
	/** It reaches beyond the person's data, to a link on the web. */
	openWorld?: boolean;
	run(ctx: ToolContext, input: never): Promise<ToolResult> | ToolResult;
};

export class ToolError extends Error {
	public constructor(message: string) {
		super(message);
		this.name = 'ToolError';
	}
}

const TITLES = {
	ask: 'Ask a question',
	list_bases: 'List bases',
	describe_base: 'Read the schema',
	query: 'Read with SQL',
	add_rows: 'Add rows',
	update_rows: 'Change rows',
	delete_rows: 'Delete rows',
	create_base: 'Create a base',
	create_table: 'Create a table',
	add_field: 'Add a field',
	update_field: 'Change a field',
	create_view: 'Create a view',
	update_view: 'Change a view',
	rename: 'Rename a base, table or view',
	duplicate: 'Duplicate a table, field, view or rows',
	delete: 'Delete a base, table, field or view',
	import_file: 'Import a file',
	open: 'Open a table or page',
	export: 'Download a backup',
	export_table: 'Download a table as CSV',
	move: 'Move a table, field or view',
	lookup: 'Look up a name',
	undo: 'Undo the last change',
	add_photo: 'Upload a photo',
	get_photo: 'Look at a photo'
};

const LISTED = 30;

function listed(candidates: readonly { name: string }[]): string {
	const shown = candidates.slice(0, LISTED).map((candidate) => JSON.stringify(candidate.name));
	return `${shown.join(', ')}${candidates.length > LISTED ? ', …' : ''}`;
}

function resolve<T extends { id: string; name: string }>(
	candidates: readonly T[],
	ref: string,
	kind: string,
	where: string
): T {
	const byId = candidates.find((candidate) => candidate.id === ref);
	if (byId !== undefined) {
		return byId;
	}
	const named = candidates.filter((candidate) => sameName(candidate.name, ref));
	if (named.length === 1) {
		return named[0];
	}
	const scope = where === '' ? '' : ` ${where}`;
	const missing = `${kind} "${ref}"${scope}`;
	if (named.length > 1) {
		throw new ToolError(
			`"${ref}" names ${named.length} ${kind}s${scope}: ${named.map((candidate) => candidate.id).join(', ')}; give the id`
		);
	}
	if (candidates.length === 0) {
		throw new ToolError(`no ${missing}: there is none`);
	}
	throw new ToolError(`no ${missing}; the ${kind}s are ${listed(candidates)}`);
}

function givenName(name: string, kind: string): string {
	const trimmed = name.trim();
	if (trimmed === '') {
		throw new ToolError(`a ${kind} needs a name`);
	}
	return trimmed;
}

function freeName(
	taken: readonly { id: string; name: string }[],
	name: string,
	kind: string,
	where: string,
	self?: string
): string {
	const trimmed = givenName(name, kind);
	const holder = nameTaken(taken, trimmed, self);
	if (holder !== undefined) {
		throw new ToolError(
			`${where} already has a ${kind} named "${holder.name}" (${holder.id}); pick another name`
		);
	}
	return trimmed;
}

export function findBase(ws: Workspace, ref: string | undefined): BaseDef {
	if (ref !== undefined) {
		return resolve(ws.everyBase(), ref, 'base', '');
	}
	const own = ws.bases();
	const bases = own.length === 1 ? own : ws.everyBase();
	if (bases.length !== 1) {
		throw new ToolError(
			bases.length === 0
				? 'there is no base yet: create_base or create_table makes one'
				: `give base: the bases are ${listed(bases)}`
		);
	}
	return bases[0];
}

const SHARED = z
	.strictObject({ by: z.string(), role: z.enum(ROLES) })
	.optional()
	.describe(
		'someone else shares this one table with the person: an editor may add, change and delete its rows, a viewer only read them'
	);

function sharedAs({ name, role }: BaseDef): { shared?: { by: string; role: Role } } {
	return role === null ? {} : { shared: { by: name, role } };
}

export function findTable(
	ws: Workspace,
	baseId: string,
	ref: string,
	among = ws.tables(baseId)
): TableDef {
	return resolve(among, ref, 'table', `in ${ws.base(baseId)?.name ?? baseId}`);
}

const tablesOf = (ws: Workspace, bases: BaseDef[]): TableDef[] =>
	bases.flatMap((base) => ws.tables(base.id));

const namedBy =
	(ref: string) =>
	(item: { id: string; name: string }): boolean =>
		item.id === ref || sameName(item.name, ref);

/** The table a call names, with the base that shows it: looked up in all of them when none is given. */
export function locate(
	ws: Workspace,
	baseRef: string | undefined,
	ref: string
): { base: BaseDef; table: TableDef } {
	let table: TableDef;
	if (baseRef === undefined) {
		if (ws.everyBase().length === 0) findBase(ws, undefined);
		const own = tablesOf(ws, ws.bases());
		table = resolve(own.some(namedBy(ref)) ? own : tablesOf(ws, ws.everyBase()), ref, 'table', '');
	} else {
		const { id } = findBase(ws, baseRef);
		const here = ws.tables(id);
		// A table moved since the caller learnt its base is still found through it.
		const left = here.some(namedBy(ref))
			? []
			: tablesOf(ws, ws.bases()).filter((item) => item.base === id && item.space !== id);
		table = findTable(ws, id, ref, [...here, ...left]);
	}
	return { base: findBase(ws, table.space), table };
}

function linkTarget(ws: Workspace, baseId: string, ref: string): TableDef {
	const near = ws.tables(baseId);
	return findTable(ws, baseId, ref, near.some(namedBy(ref)) ? near : ws.reach(baseId));
}

/** A record a call names by id, through the base that shows it or the one holding its records. */
function byId(
	ws: Workspace,
	baseRef: string | undefined,
	id: string
): { base: BaseDef; rec: Rec | undefined } {
	const rec = ws.live(id);
	const table = rec?.kind === 'table' ? rec : ws.get(rec?.parent ?? '');
	const shown = table?.kind === 'table' ? ws.spaceOf(table) : rec?.base;
	const base = findBase(ws, baseRef ?? shown);
	if (rec === undefined || (shown !== base.id && rec.base !== base.id)) {
		return { base, rec: undefined };
	}
	return { base: findBase(ws, shown), rec };
}

export function findField(ws: Workspace, tableId: string, ref: string): FieldDef {
	return resolve(ws.fields(tableId), ref, 'field', `in ${ws.table(tableId)?.name ?? tableId}`);
}

/** The row an id or a title stands for, the title read whatever the type of the table's main field. */
function findTitled(ws: Workspace, tableId: string, ref: string, linked = ''): string {
	const live = ws.live(ref);
	if (live?.kind === 'row' && live.parent === tableId) return ref;

	const rows = ws.rows(tableId).map((row) => ({ id: row.id, title: ws.rowTitle(row.id) }));
	const titles = rows.map((row) => row.title);
	const primary = ws.primaryField(tableId);
	const typed = primary === undefined ? null : coerce(primary, ref);
	const title =
		matchName(titles, ref) ?? (typed === null ? undefined : matchName(titles, String(typed)));
	const matches = title === undefined ? [] : rows.filter((row) => sameName(row.title, title));
	const table = ws.table(tableId)?.name ?? tableId;

	if (matches.length === 0) {
		throw new ToolError(
			`no row "${ref}" in ${table}${linked}; give its title or its _id, which query lists`
		);
	}
	if (matches.length > 1) {
		throw new ToolError(
			`${matches.length} rows of ${table} read "${ref}" (${matches.map((row) => row.id).join(', ')}); give the _id`
		);
	}
	return matches[0].id;
}

function findView(ws: Workspace, table: TableDef, ref: string): ViewDef {
	return resolve(ws.views(table.id), ref, 'view', `on ${table.name}`);
}

/** What a change would alter: a tool must not answer "updated" when nothing does. */
function altering(ws: Workspace, changes: Change[]): Change[] {
	// A later change to the same record is measured against the earlier ones: it may put a value back.
	const written = new Map<string, Record<string, unknown>>();
	return changes.flatMap((change) => {
		const data: Record<string, unknown> = written.get(change.id) ?? ws.get(change.id)?.data ?? {};
		written.set(change.id, { ...data, ...change.set });
		const set = Object.fromEntries(
			Object.entries(change.set).filter(([key, value]) => {
				const next = JSON.parse(JSON.stringify(value ?? null)) as Value;
				// A choice is stored with a rank the input never carries.
				if (compositeOf(change.kind) === key) {
					const parts = changedParts(key, data[key] as Value | undefined, next);
					if (parts !== null) return parts.keys.length > 0;
				}
				return !isDeepStrictEqual(data[key] ?? null, next);
			})
		);
		return Object.keys(set).length === 0 ? [] : [{ ...change, set }];
	});
}

function unchanged(what: string): ToolError {
	return new ToolError(`nothing was changed: ${what} already reads that way`);
}

type Alike = { name: string; existing: string };

function alike(taken: readonly { name: string }[], name: string): Alike[] {
	return lookalikes(
		taken.map((other) => other.name),
		name
	).map((existing) => ({ name, existing }));
}

const ALIKE = z
	.array(z.strictObject({ name: z.string(), existing: z.string() }))
	.optional()
	.describe(
		'new names differing from an existing one by case or accents only: tell the person, who may have meant that one'
	);

const likeness = (found: Alike[]): { alike?: Alike[] } =>
	found.length === 0 ? {} : { alike: found };

type ChoiceInput = string | { name: string; color: (typeof DATA_COLORS)[number] };

/** A choice keeps its colour unless one is given, a new one without takes the next; `renamed` gathers those spelled anew. */
function choicesOf(
	given: ChoiceInput[] | undefined,
	previous: Choice[] = [],
	renamed = new Map<string, string>()
): Choice[] {
	const spelled = (given ?? []).map((item) => (typeof item === 'string' ? item : item.name));
	// A choice given as spelled is that one: no other spelling may take it.
	const free = previous.map((choice) => choice.name).filter((name) => !spelled.includes(name));
	const choices: Choice[] = [];
	for (const item of given ?? []) {
		const asked = typeof item === 'string' ? item : item.name;
		const before =
			previous.find((choice) => choice.name === asked) ??
			previous.find((choice) => choice.name === matchChoice(free, asked));
		const name = before?.name === asked ? asked : asked.trim();
		const taken = choices.map((choice) => choice.name);
		if (before === undefined ? matchChoice(taken, name) !== undefined : taken.includes(name)) {
			throw new ToolError(`the choice "${asked}" is given twice`);
		}
		if (before !== undefined && before.name !== name) renamed.set(before.name, name);
		const kept = before === undefined ? nextChoice(choices, name) : { ...before, name };
		choices.push(typeof item === 'string' ? kept : { name, color: item.color });
	}
	return choices;
}

/** The field's own list with some spelled anew and some added, so it need not be sent back whole. */
function editedChoices(
	previous: Choice[],
	rename: Record<string, string>,
	add: ChoiceInput[],
	renamed: Map<string, string>
): Choice[] {
	const choices = [...previous];
	const names = () => choices.map((choice) => choice.name);
	for (const [from, to] of Object.entries(rename)) {
		const name = to.trim();
		const old = names().includes(from) ? from : matchChoice(names(), from);
		if (old === undefined) {
			if (names().includes(name)) continue;
			throw new ToolError(`no choice "${from}" (${names().join(', ')})`);
		}
		const taken = matchChoice(
			names().filter((other) => other !== old),
			name
		);
		if (taken !== undefined) throw new ToolError(`"${taken}" is a choice already`);
		const at = names().indexOf(old);
		choices[at] = { ...choices[at], name };
		if (old !== name) renamed.set(old, name);
	}
	for (const item of add) {
		const name = (typeof item === 'string' ? item : item.name).trim();
		if (matchChoice(names(), name) !== undefined) continue;
		choices.push(
			typeof item === 'string' ? nextChoice(choices, name) : { name, color: item.color }
		);
	}
	return choices;
}

function storedFormula(
	ws: Workspace,
	tableId: string,
	formula: string,
	without: string | null = null
): string {
	try {
		return toStored(formula, scopeOf(ws, tableId, without));
	} catch (error) {
		// The model reads English.
		throw new ToolError(
			error instanceof FormulaError ? formulaText(fieldCatalog.en, error) : String(error)
		);
	}
}

const QUERY_MS = SQL_LIMITS.ms;

function sqlRefusal(message: string): string {
	if (message === 'interrupted') {
		return `the query ran past ${QUERY_MS} ms; aggregate, filter or read fewer rows`;
	}
	return message === 'failed' ? 'the query failed on the server' : message;
}

/** A query sees one base's tables: one it misses, moved or never there, is said to be where it is. */
function elsewhere(ws: Workspace, baseId: string, message: string): string {
	const missed = /no such table: (?:main\.)?(.+)$/u.exec(message)?.[1];
	if (missed === undefined) return sqlRefusal(message);
	const named = tablesOf(ws, ws.bases()).filter(
		(item) => item.space !== baseId && sameName(item.name, missed)
	);
	const moved = named.find((item) => item.base === baseId);
	const table = moved ?? named[0];
	if (table === undefined) return message;
	const found = moved === undefined ? `A table named "${table.name}" is` : `"${table.name}" is now`;
	return `${message}. ${found} in the base "${ws.base(table.space)?.name}": query it there`;
}

function formulaRefusal(message: string): string {
	if (message === BARE_AGGREGATE) {
		return "a formula works row by row; a column total is the grid's totals, set with update_view";
	}
	if (message === 'interrupted') {
		return `the formula ran past ${QUERY_MS} ms over this table's rows; simplify it`;
	}
	return message === 'failed'
		? 'the formula check failed on the server'
		: `SQLite refuses the formula: ${message}`;
}

async function inWorker<K extends SqlTask['kind']>(
	ws: Workspace,
	baseId: string,
	task: Extract<SqlTask, { kind: K }>,
	refusal: (message: string) => string
): Promise<SqlResult[K]> {
	try {
		const records = computeRecords(
			ws,
			baseId,
			'table' in task ? [task.table] : [],
			'stored' in task ? task : undefined
		);
		return await sqlPool.run(records, baseId, task);
	} catch (error) {
		throw error instanceof SqlRefusal ? new ToolError(refusal(error.message)) : error;
	}
}

async function frozenValues(
	ws: Workspace,
	baseId: string,
	tableId: string,
	stored: string
): Promise<Map<string, SqlValue>> {
	return new Map(
		await inWorker(ws, baseId, { kind: 'formula-values', table: tableId, stored }, formulaRefusal)
	);
}

async function validateFormula(ws: Workspace, tableId: string, stored: string): Promise<void> {
	const table = ws.table(tableId);
	if (table === undefined) {
		return;
	}
	const problem = await inWorker(
		ws,
		table.space,
		{ kind: 'formula-problem', table: tableId, stored },
		formulaRefusal
	);
	if (problem !== null) {
		throw new ToolError(formulaRefusal(problem));
	}
}

/** The formula fields of a table not written yet, each checked on a copy that holds what comes before it. */
async function formulaFields(
	ws: Workspace,
	table: Change[],
	baseId: string,
	tableId: string,
	fields: FieldInput[]
): Promise<Change[]> {
	if (!fields.some((field) => field.type === 'formula')) return [];
	const draft = new Workspace();
	const clock = new Hlc('ai');
	for (const record of ws.records.values()) draft.put(record);
	for (const change of table) draft.stamp(change, clock.tick());

	const out: Change[] = [];
	for (const [index, field] of fields.entries()) {
		if (field.type !== 'formula') continue;
		const spec = fieldSpec(draft, baseId, field, tableId);
		await validateFormula(draft, tableId, spec.expr ?? '');
		const made = addField(draft, tableId, spec, index);
		for (const change of made.changes) draft.stamp(change, clock.tick());
		out.push(...made.changes);
	}
	return out;
}

async function validateConditions(
	ws: Workspace,
	tableId: string,
	config: ViewConfig
): Promise<void> {
	const conditions = [
		...(config.filters ?? []),
		...(config.colors ?? []).flatMap((rule) => ('when' in rule ? [rule.when] : []))
	];
	for (const condition of conditions) {
		if (condition.op === 'formula') await validateFormula(ws, tableId, String(condition.value));
	}
}

const BASE = z
	.string()
	.optional()
	.describe('name or id of the base; leave out when there is only one');
const TABLE = z.string().describe('name or id of the table');
const CELL = z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())], {
	error: (issue) =>
		`${JSON.stringify(issue.input)} is not a value: give text, a number, a boolean, null, or an array of texts`
});
export const ROW_VALUES = z
	.record(z.string(), CELL)
	.describe(
		'values by field name: text; a number (an amount for currency, points for percent: 25 for 25%, a score on the scale for rating); "h:mm:ss" or seconds for a duration; a YYYY-MM-DD date, YYYY-MM-DDTHH:MM for a datetime; a boolean for a check; the choice text; an array of choice texts for choices; the title (main field) or _id of the linked row; a URL, email or phone as text; for an image, a link to it, an attached file\'s id or a stored image\'s id, or an array of them'
	);

const FORMAT = {
	decimals: z
		.number()
		.int()
		.min(0)
		.max(6)
		.optional()
		.describe(
			'number, currency, percent, and a formula shown as one: the decimals shown; leave out for automatic'
		),
	grouping: z
		.boolean()
		.optional()
		.describe('number: false for a year, an ID or a code, so 12345 never reads 12,345'),
	unit: z.string().optional().describe('number: shown after it, such as kg or km'),
	currency: z
		.string()
		.regex(/^[A-Z]{3}$/u)
		.optional()
		.describe('currency, and a formula shown as currency: the ISO code, such as EUR or USD'),
	dateStyle: z
		.enum(DATE_STYLES)
		.optional()
		.describe(
			'date, datetime, and a formula shown as a date: short reads "28 Dec" (with the year when not this one), numeric "12/28/2026" in the reader\'s order, weekday "Mon, Dec 28", long "December 28, 2026", iso "2026-12-28"; short when left out'
		),
	result: z
		.enum(RESULT_TYPES)
		.optional()
		.describe(
			'formula: how its result reads; percent reads the result as points, 25 for 25%; automatic when left out'
		),
	min: z.number().int().min(0).max(1).optional().describe('rating: the lowest score, 0 or 1'),
	max: z
		.number()
		.int()
		.min(2)
		.max(10)
		.optional()
		.describe('rating: the highest score, 5 when left out'),
	step: z
		.number()
		.positive()
		.optional()
		.describe("number: the step of the entry form's plus and minus; rating: 0.5 for half points"),
	seconds: z.boolean().optional().describe('duration: shown as h:mm:ss rather than h:mm')
};

type FormatInput = { [key in FormatKey]?: FieldDef[key] };

/** The format keys given for this type, with what the field had for the rest. */
function formatOf(type: FieldDef['type'], input: FormatInput, field?: FieldDef): FormatInput {
	const out: Record<string, unknown> = {};
	for (const key of FORMAT_OF[type]) {
		out[key] = input[key] ?? (field?.type === type ? field[key] : undefined);
	}
	return out as FormatInput;
}

const TYPE = z
	.enum(FIELD_TYPES)
	.describe(
		'text; longtext for notes over several lines; number for counts, measures and years (a year without grouping); currency for money; percent; rating for a score on a scale, such as stars or out of 10; duration for a length of time; date; datetime when the time of day matters; choice for one label out of a few; choices for several labels, such as tags; check for yes or no; link to a row of another table; url; email; phone; formula for a computed value'
	);

const CHOICES = z
	.array(
		z.union([z.string(), z.strictObject({ name: z.string().min(1), color: z.enum(DATA_COLORS) })])
	)
	.describe(
		`for a choice or choices field, in order: a name, or {name, color} to set its colour (${DATA_COLORS.join(', ')}); a name alone keeps the colour it has, a new one takes the next`
	);

const FIELD = z.strictObject({
	name: z.string().min(1),
	type: TYPE,
	...FORMAT,
	choices: CHOICES.optional(),
	target: z.string().optional().describe('for a link field: the linked table'),
	formula: z
		.string()
		.optional()
		.describe(
			'for a formula field: an SQLite expression over the fields of the row, names in double quotes, such as "Weight" * (1 + "Reps" / 30.0). Divide by 30.0 rather than 30: SQLite divides integers as integers. An aggregate needs OVER, such as SUM("Weight") OVER () for the column total on every row. Sheets names work too: IF, IFS, IFERROR, LEFT, RIGHT, MID, LEN, CONCATENATE, TEXTJOIN, SUBSTITUTE, PROPER, FIND, SEARCH, REGEXMATCH, REGEXEXTRACT, REGEXREPLACE, TODAY(), NOW(), YEAR, MONTH, DAY, WEEKDAY, ISOWEEKNUM, DAYS, DATEDIF, EDATE, EOMONTH, NETWORKDAYS, INT, ROUNDUP, ROUNDDOWN, AVERAGE, COUNTA, COUNTUNIQUE, COUNTIF, SUMIF, AVERAGEIF; dates are YYYY-MM-DD text, so DAYS(TODAY(), "Date") counts days where TODAY() - "Date" does not. "Link"."Field" reads a field of the row a link field points to. An aggregate over a table that links here folds its linked rows: SUM("Sets"."Weight" * "Sets"."Reps"), COUNT("Sets"); it needs that table to link here through one field. A name is the row\'s own field first, then a linking table.'
		),
	description: z.string().optional().describe('one sentence saying what the field holds')
});

type FieldInput = z.infer<typeof FIELD>;

const OUTPUTS = LOOKUP_PROVIDERS.map(
	(provider) => `${provider}: ${Object.keys(LOOKUP_OUTPUTS[provider]).join(', ')}`
).join('; ');

const PROVIDER = z.union([z.enum(LOOKUP_PROVIDERS), z.string().regex(/^c_[a-z0-9]{8,32}$/u)]);

const LOOKUP_SET = z
	.strictObject({
		provider: PROVIDER,
		near: z
			.string()
			.optional()
			.describe(
				'places and address only: "latitude,longitude" to suggest around, such as 48.877,2.341'
			),
		nearName: z
			.string()
			.optional()
			.describe(
				'the address or place name that near is, which the person reads; give it with near'
			),
		fields: z
			.record(z.string(), z.string())
			.optional()
			.describe('which field each output fills, {output: field name or id}')
	})
	.nullable()
	.describe(
		`for a text field holding a name or a street address (address: a field named as one has it already): suggest real things as it is typed, the pick filling other fields. Outputs by provider, food values per 100 g: ${OUTPUTS}. A connected service (list_services, connect_service) is a provider too, by its id, its outputs by their names. It replaces the whole setting, so give near and fields again to keep them. null turns it off`
	);

type LookupInput = {
	provider: ProviderId;
	near?: string;
	nearName?: string;
	fields?: Record<string, string>;
} | null;

function nearOf(near: string | undefined): string | null {
	if (near === undefined) return null;
	const point = near.replace(/\s+/gu, '');
	if (!NEAR.test(point))
		throw new ToolError(`near is "latitude,longitude", such as 48.877,2.341, not "${near}"`);
	return point;
}

const LOOKED_UP = 5;

type Outputs = Record<string, FieldDef['type']>;

/** What a provider can fill; `provider` is a built-in one or a service the account connected. */
function outputsOf(ctx: ToolContext, provider: ProviderId): Outputs {
	if (!isConnector(provider)) return LOOKUP_OUTPUTS[provider];
	const made = ctx.connectors?.list().find((one) => one.id === provider);
	if (made === undefined) {
		throw new ToolError(`no connected service ${provider}: list_services gives them`);
	}
	return Object.fromEntries(made.values.map((value) => [value.name, value.type]));
}

function typed(
	outputs: Outputs,
	values: Record<string, string>
): Record<string, string | number | string[]> {
	return Object.fromEntries(
		Object.entries(values).flatMap(([output, text]): [string, string | number | string[]][] => {
			const type = Object.hasOwn(outputs, output) ? outputs[output] : undefined;
			// What no field takes by name, such as a whole address on one line.
			if (type === undefined) return [];
			if (type === 'number') return [[output, parseNumber(text) ?? text]];
			if (type === 'choices') return [[output, text.split(';').map((name) => name.trim())]];
			return [[output, text]];
		})
	);
}

/** `self` is the field that suggests, absent while it is being added. */
function lookupSpec(
	ctx: ToolContext,
	tableId: string,
	type: FieldDef['type'],
	input: LookupInput,
	self?: string,
	prior?: LookupSpec | null
): LookupSpec | null {
	if (input === null) return null;
	if (type !== 'text') throw new ToolError(`only a text field can suggest, not a ${type} field`);
	const { provider } = input;
	if (input.near !== undefined && provider !== 'places' && provider !== 'address')
		throw new ToolError('only places and address take near');
	const { ws } = ctx;
	const outputs = outputsOf(ctx, provider);
	const map: Record<string, string> = {};
	for (const [output, ref] of Object.entries(input.fields ?? {})) {
		if (!Object.hasOwn(outputs, output)) {
			throw new ToolError(
				`${provider} has no "${output}"; it has ${Object.keys(outputs).join(', ')}`
			);
		}
		const target = findField(ws, tableId, ref);
		if (target.id === self)
			throw new ToolError(`"${target.name}" already takes the name itself; leave it out of fields`);
		if (!fits(outputs[output], target.type)) {
			throw new ToolError(
				`"${target.name}" is a ${target.type} field: ${output} needs a ${outputs[output]} field`
			);
		}
		map[output] = target.id;
	}
	const around = provider === 'address' && input.near === undefined ? nearby(ws, tableId) : null;
	const near = around === null ? nearOf(input.near) : around.near;
	const nearName =
		input.nearName?.trim() ||
		around?.nearName ||
		(prior?.near === near ? prior?.nearName : undefined);
	return { provider, near, ...(near === null || !nearName ? {} : { nearName }), map };
}

function fillSet(
	ws: Workspace,
	field: FieldDef,
	type: FieldDef['type'],
	fill: { prompt: string; web?: boolean; new_rows?: boolean } | null
): Value {
	if (fill === null) return null;
	if (!canFill(type)) throw new ToolError(`a ${type} field can't be filled by AI`);
	const fields = ws.fields(field.table);
	const prompt = promptToStored(fill.prompt.trim(), fields);
	const unknown = [...prompt.replace(/\{\{[a-z]_[a-z0-9]+\}\}/gu, '').matchAll(/\{([^{}]+)\}/gu)];
	if (unknown.length > 0) {
		throw new ToolError(
			`no field named ${unknown.map((match) => `"${match[1]}"`).join(', ')}; the fields are ${fields.map((other) => `"${other.name}"`).join(', ')}`
		);
	}
	const auto = fill.new_rows === true;
	return { prompt, web: fill.web === true, auto, since: auto ? Date.now() : 0 };
}

function fieldSpec(ws: Workspace, baseId: string, input: FieldInput, tableId?: string): FieldSpec {
	const spec: FieldSpec = {
		name: input.name,
		type: input.type,
		description: input.description ?? null,
		...formatOf(input.type, input)
	};

	if (hasChoices(input.type)) {
		spec.choices = choicesOf(input.choices);
	}
	if (input.type === 'link') {
		if (input.target === undefined) {
			throw new ToolError('a link field needs target');
		}
		spec.target = linkTarget(ws, baseId, input.target).id;
	}
	if (input.type === 'formula') {
		if (input.formula === undefined || tableId === undefined) {
			throw new ToolError('a formula field needs formula');
		}
		spec.expr = storedFormula(ws, tableId, input.formula);
	}

	return spec;
}

// A described null keeps the two branches apart: `type: ["string", "null"]` is less portable.
function fieldOrNull(cleared: string) {
	return z.union([z.string(), z.null().describe(`clears it: ${cleared}`)]);
}

const CONDITION_VALUE = z.union([
	z.string(),
	z.number(),
	z.boolean(),
	z.array(z.union([z.string().describe('a name or a date'), z.number().describe('a number')]))
]);

const CONDITION = z
	.strictObject({
		field: z.union([z.string(), z.null().describe('with op "formula"')]).describe('the field'),
		op: z.enum(OPS),
		value: CONDITION_VALUE.optional().describe(
			`none for empty, filled, checked, unchecked; [low, high] for between; a list of choices or linked row titles for any-of and none-of; a date as YYYY-MM-DD, ${RELATIVE_DAYS.join(', ')}, or past-N-days, past-N-weeks, past-N-months (from N before today to today); a formula over field names for "formula", true rows matching`
		)
	})
	.describe(
		'ops by field: text contains, not-contains, is, is-not, starts, ends; numbers is, is-not, gt, gte, lt, lte, between, not-between; dates is, before, after, between; choice, choices and link any-of, none-of; check checked, unchecked; all but check empty, filled; all but check and image also contains, not-contains, on the text the cell shows'
	);

const COLOR = z.enum(DATA_COLORS);

const COLOR_RULE = z.union([
	z.strictObject({ when: CONDITION, color: COLOR }),
	z.strictObject({
		choices: z.string().describe("a choice field: rows take their choice's colour")
	}),
	z.strictObject({
		scale: z.string().describe('a number field shaded from its lowest to its highest shown value'),
		color: COLOR
	})
]);

function conditionOf(ws: Workspace, tableId: string, input: z.infer<typeof CONDITION>): Condition {
	if (input.op === 'formula') {
		if (typeof input.value !== 'string' || input.value.trim() === '') {
			throw new ToolError('a "formula" condition needs the formula as value');
		}
		return { field: null, op: 'formula', value: storedFormula(ws, tableId, input.value) };
	}
	if (input.field === null) throw new ToolError(`op "${input.op}" needs a field`);
	const field = findField(ws, tableId, input.field);
	const kind = kindOf(field);
	if (!opsFor(kind).includes(input.op)) {
		throw new ToolError(`${field.name} takes ${opsFor(kind).join(', ')}, not ${input.op}`);
	}
	const shape = arity(input.op);
	if (shape === 'none') return { field: field.id, op: input.op };
	const value = input.value;
	if (value === undefined) throw new ToolError(`op "${input.op}" on ${field.name} needs a value`);
	if (shape === 'two' && !(Array.isArray(value) && value.length === 2)) {
		throw new ToolError(`op "${input.op}" needs [low, high]`);
	}
	const items = Array.isArray(value) ? value : [value];
	if (kind === 'date' && items.some((item) => daySpan(item, '2000-01-01') === null)) {
		throw new ToolError(
			`a date is YYYY-MM-DD or one of ${RELATIVE_DAYS.join(', ')}, past-N-days, past-N-weeks, past-N-months`
		);
	}
	if (shape !== 'list') return { field: field.id, op: input.op, value };
	if (kind === 'link') {
		const ids = items.map((item) => findTitled(ws, field.target ?? '', String(item)));
		return { field: field.id, op: input.op, value: ids };
	}
	if (kind === 'choice' || kind === 'choices') {
		const choices = field.choices.map((choice) => choice.name);
		const names = items.map((item) => {
			const found = matchChoice(choices, String(item));
			if (found === undefined) {
				throw new ToolError(
					`${field.name} has no choice "${String(item)}"; its choices are ${choices.join(', ')}`
				);
			}
			return found;
		});
		return { field: field.id, op: input.op, value: names };
	}
	return { field: field.id, op: input.op, value: items.map(String) };
}

function colorRuleOf(ws: Workspace, tableId: string, input: z.infer<typeof COLOR_RULE>): ColorRule {
	if ('when' in input) return { when: conditionOf(ws, tableId, input.when), color: input.color };
	if ('choices' in input) {
		const field = findField(ws, tableId, input.choices);
		if (!hasChoices(field.type)) throw new ToolError(`${field.name} is not a choice field`);
		return { choices: field.id };
	}
	const field = findField(ws, tableId, input.scale);
	if (kindOf(field) !== 'number') throw new ToolError(`${field.name} holds no numbers to scale`);
	return { scale: field.id, color: input.color };
}

function totalsOf(
	ws: Workspace,
	tableId: string,
	input: Record<string, Total | null>
): Record<string, Total> {
	const totals: Record<string, Total> = {};
	for (const [name, total] of Object.entries(input)) {
		const field = findField(ws, tableId, name);
		if (total === null) continue;
		if (!totalsFor(field).includes(total)) {
			throw new ToolError(`${field.name} totals as ${totalsFor(field).join(', ')}, not ${total}`);
		}
		totals[field.id] = total;
	}
	return totals;
}

function describeCondition(
	ws: Workspace,
	view: ViewDef,
	condition: Condition
): z.infer<typeof CONDITION> {
	if (condition.op === 'formula') {
		const stored = typeof condition.value === 'string' ? condition.value : '';
		return {
			field: null,
			op: 'formula',
			value: toDisplay(stored, namesIn(ws, ws.table(view.table)?.space ?? view.base))
		};
	}
	const field = condition.field === null ? undefined : ws.field(condition.field);
	const out: z.infer<typeof CONDITION> = {
		field: field?.name ?? condition.field,
		op: condition.op
	};
	if (condition.value === undefined) return out;
	const value = condition.value;
	out.value =
		field?.type === 'link' && Array.isArray(value)
			? value.map((id) => ws.rowTitle(String(id)))
			: (value as z.infer<typeof CONDITION_VALUE>);
	return out;
}

function describeColor(ws: Workspace, view: ViewDef, rule: ColorRule): z.infer<typeof COLOR_RULE> {
	const name = (id: string): string => ws.field(id)?.name ?? id;
	if ('when' in rule)
		return {
			when: describeCondition(ws, view, rule.when),
			color: rule.color as z.infer<typeof COLOR>
		};
	if ('choices' in rule) return { choices: name(rule.choices) };
	return { scale: name(rule.scale), color: rule.color as z.infer<typeof COLOR> };
}

const PICKED = z.string().describe('a choice, link or text field of the table');

const CHOICE_SOURCE = z.strictObject({
	field: PICKED.describe('the field whose options come from another table'),
	table: z.string().describe('that other table of the same base, one row per option'),
	name: z.string().optional().describe('its field naming each option'),
	where: z
		.strictObject({ field: z.string(), equals: PICKED })
		.nullable()
		.optional()
		.describe(
			'only its rows whose `field` reads as what is picked in `equals`, such as {"field": "Session", "equals": "Session"}'
		),
	count: fieldOrNull('one row per option')
		.optional()
		.describe('its number field saying how many rows of an option a day takes'),
	starts: z
		.array(z.strictObject({ field: z.string(), from: z.string() }))
		.optional()
		.describe(
			'fields of this table and the field of the other one each starts from before any row, and shows as its target'
		)
});

const VIEW_CONFIG = z
	.strictObject({
		hidden: z.array(z.string()).optional().describe('grid: hidden fields'),
		sort: z
			.array(z.strictObject({ field: z.string(), dir: z.enum(['asc', 'desc']) }))
			.nullable()
			.optional()
			.describe(
				'grid: the sort keys in order, each next one breaking the ties of the ones before, such as [{"field": "Date", "dir": "desc"}, {"field": "Set", "dir": "asc"}]'
			),
		filters: z
			.array(CONDITION)
			.nullable()
			.optional()
			.describe(
				'grid, list and chart: the rows shown meet every condition, such as [{"field": "Exercise", "op": "any-of", "value": ["bench press"]}] for a chart of one exercise; null or [] shows every row'
			),
		colors: z
			.array(COLOR_RULE)
			.nullable()
			.optional()
			.describe(
				'grid: colour rules in order, the first a row meets colours it, such as [{"when": {"field": "RPE", "op": "gte", "value": 9}, "color": "red"}, {"choices": "Status"}]; a scale shades its own cells'
			),
		totals: z
			.record(z.string(), z.enum(TOTALS).nullable())
			.nullable()
			.optional()
			.describe(
				'grid: the totals row, field to total over the shown rows, such as {"Weight": "sum", "RPE": "avg", "Done": "checked"}; checked is the share ticked; null removes one, or all'
			),
		tall: z
			.boolean()
			.optional()
			.describe('grid: rows three times as tall, for larger images and text on three lines'),
		fields: z
			.array(z.string())
			.optional()
			.describe(
				'entry: the fields to fill, in order; a new view keeps every field filled by hand, update_view narrows them'
			),
		match: z
			.array(z.string())
			.optional()
			.describe(
				'entry: the fields that identify "last time" for prefilling, in order, such as ["Exercise"]; with two or more, the first repeats its last occurrence row by row, such as ["Session", "Exercise"]'
			),
		daily: z
			.array(z.string())
			.optional()
			.describe(
				'entry: fields picked once a day and kept for the rows added that day, such as ["Shop"]'
			),
		source: CHOICE_SOURCE.nullable()
			.optional()
			.describe(
				'entry: the options of one field are the rows of another table, in its order, with their progress through the day; what is left out is matched by field names; null removes it'
			),
		keep: z
			.union([
				z.boolean(),
				z.null().describe('the rows decide: filled where they repeat within a day, as sets do')
			])
			.optional()
			.describe(
				'entry: whether the last numbers are filled in for the next row; false shows them as grey hints'
			),
		group: fieldOrNull('no groups')
			.optional()
			.describe(
				'list and grid: the field to group rows by; a grid shows each group under a collapsible header carrying its totals as subtotals'
			),
		title: fieldOrNull('the first text field')
			.optional()
			.describe('list: the field shown as the title'),
		show: z.array(z.string()).optional().describe('list: the fields shown under the title'),
		cover: fieldOrNull('no cover')
			.optional()
			.describe('list: an image field whose first image tops each row, laid out as cards'),
		kind: z.enum(['bar', 'line']).optional().describe('chart'),
		x: fieldOrNull('no x').optional().describe('chart: the x field, often a date'),
		bucket: z
			.enum(['day', 'week', 'month'])
			.nullable()
			.optional()
			.describe('chart: how dates are grouped'),
		agg: z.enum(['count', 'sum', 'avg', 'max', 'min']).optional().describe('chart'),
		y: fieldOrNull('no y').optional().describe('chart: the aggregated field, except for count'),
		color: fieldOrNull('one series')
			.optional()
			.describe('chart: a choice field that splits the series'),
		rolling: z
			.number()
			.int()
			.min(2)
			.max(90)
			.nullable()
			.optional()
			.describe('line chart: rolling average over N days; null for none'),
		goal: z
			.union([z.number(), z.null().describe('removes it')])
			.optional()
			.describe(
				'chart: a target per x group (per day when dates are grouped by day), drawn as a line; null removes it'
			)
	})
	.describe('the view settings, fields given by name; null clears a setting');

/** A form that leaves out a field a person fills leaves it empty for good: a new one holds them all. */
function handFilled(ws: Workspace, tableId: string): string[] {
	return ws
		.fields(tableId)
		.filter((field) => field.type !== 'formula' && !field.fill?.auto)
		.map((field) => field.id);
}

function choiceSource(
	ws: Workspace,
	tableId: string,
	input: z.infer<typeof CHOICE_SOURCE>
): ChoiceSource {
	const picked = (name: string): FieldDef => {
		const field = findField(ws, tableId, name);
		if (!['choice', 'link', 'text'].includes(field.type))
			throw new ToolError(`${name} is not a choice, link or text field`);
		return field;
	};
	const own = picked(input.field);
	const other = linkTarget(ws, ws.table(tableId)?.space ?? '', input.table);
	if (other.id === tableId)
		throw new ToolError('the options come from another table than this one');
	const theirs = (name: string): string => findField(ws, other.id, name).id;

	const source = defaultSource(ws, own, other.id);
	if (source === undefined) throw new ToolError(`${other.name} has no field to name the options`);
	if (input.name !== undefined) source.name = theirs(input.name);
	if (input.where === null) delete source.where;
	else if (input.where !== undefined) {
		source.where = { field: theirs(input.where.field), equals: picked(input.where.equals).id };
	}
	if (input.count === null) delete source.count;
	else if (input.count !== undefined) source.count = theirs(input.count);
	if (input.starts !== undefined) {
		source.starts = input.starts.map((start) => ({
			field: findField(ws, tableId, start.field).id,
			from: theirs(start.from)
		}));
	}
	return source;
}

function viewConfig(
	ws: Workspace,
	tableId: string,
	input: z.infer<typeof VIEW_CONFIG>
): ViewConfig {
	const id = (name: string | null | undefined): string | null =>
		name == null ? null : findField(ws, tableId, name).id;
	const ids = (names: string[] | undefined): string[] | undefined =>
		names?.map((name) => findField(ws, tableId, name).id);

	const config: ViewConfig = {};
	if (input.hidden !== undefined) config.hidden = ids(input.hidden);
	if (input.sort !== undefined)
		config.sort =
			input.sort === null
				? null
				: input.sort
						.map((key) => ({ field: findField(ws, tableId, key.field).id, dir: key.dir }))
						.filter((key, at, all) => all.findIndex((one) => one.field === key.field) === at);
	if (input.filters !== undefined)
		config.filters = (input.filters ?? []).map((condition) => conditionOf(ws, tableId, condition));
	if (input.colors !== undefined)
		config.colors = (input.colors ?? []).map((rule) => colorRuleOf(ws, tableId, rule));
	if (input.totals !== undefined)
		config.totals = input.totals === null ? {} : totalsOf(ws, tableId, input.totals);
	if (input.tall !== undefined) config.tall = input.tall;
	if (input.fields !== undefined) config.fields = ids(input.fields);
	if (input.match !== undefined) config.match = ids(input.match);
	if (input.daily !== undefined) config.daily = ids(input.daily);
	if (input.source !== undefined) {
		config.source = input.source === null ? undefined : choiceSource(ws, tableId, input.source);
	}
	if (input.keep !== undefined) config.keep = input.keep ?? undefined;
	if (input.group !== undefined) {
		config.group = id(input.group);
		if (config.group !== null && ws.field(config.group)?.type === 'image')
			throw new ToolError(`${input.group} holds images, which rows can't be grouped by`);
	}
	if (input.title !== undefined) config.title = id(input.title);
	if (input.show !== undefined) config.show = ids(input.show);
	if (input.cover !== undefined) {
		config.cover = id(input.cover);
		if (config.cover !== null && ws.field(config.cover)?.type !== 'image')
			throw new ToolError(`${input.cover} holds no images to lay rows out by`);
	}
	if (input.kind !== undefined) config.kind = input.kind;
	if (input.x !== undefined) {
		config.x = id(input.x);
		const type = config.x === null ? null : ws.field(config.x)?.type;
		if (type && type !== 'choice' && !isDated(type))
			throw new ToolError(`${input.x} can't be the x axis: use a date or a choice field`);
	}
	if (input.bucket !== undefined) config.bucket = input.bucket;
	if (input.agg !== undefined) config.agg = input.agg;
	if (input.y !== undefined) config.y = id(input.y);
	if (input.color !== undefined) config.color = id(input.color);
	if (input.rolling !== undefined) config.rolling = input.rolling;
	if (input.goal !== undefined) config.goal = input.goal ?? undefined;

	return config;
}

function requireRow(ws: Workspace, table: TableDef, id: string): void {
	const rec = ws.live(id);
	if (rec?.kind === 'row' && rec.parent === table.id) {
		return;
	}
	if (rec !== undefined && rec.kind !== 'row') {
		throw new ToolError(
			`${id} is a ${rec.kind}, not a row of ${table.name}; rows are the "_id" column of query`
		);
	}
	throw new ToolError(`no row ${id} in ${table.name}; rows are the "_id" column of query`);
}

function createdAt(rec: Rec | undefined): number | undefined {
	const at = rec?.data[CREATED];
	return typeof at === 'number' ? at : undefined;
}

/** The creation times new rows fit between to sit after or before a row, as the grid's Insert row does. */
function rowSpan(
	ws: Workspace,
	table: TableDef,
	after: string | undefined,
	before: string | undefined
): { from: number; to: number } | null {
	if (after !== undefined && before !== undefined) {
		throw new ToolError('give after or before, not both');
	}
	const anchor = after ?? before;
	if (anchor === undefined) return null;
	requireRow(ws, table, anchor);
	const rows = ws.rows(table.id);
	const index = rows.findIndex((row) => row.id === anchor);
	const here = createdAt(rows[index]) ?? Date.now();
	const next = createdAt(rows[index + (after !== undefined ? 1 : -1)]);
	const other = next ?? here + (after !== undefined ? 1 : -1);
	return after !== undefined ? { from: here, to: other } : { from: other, to: here };
}

function expected(field: FieldDef): string {
	switch (field.type) {
		case 'number':
			return 'a number';
		case 'currency':
			return 'an amount';
		case 'percent':
			return 'a percent (25 for 25%)';
		case 'rating': {
			const scale = ratingScale(field);
			return `a rating from ${scale.min} to ${scale.max}${scale.step === 1 ? '' : ' by halves'}`;
		}
		case 'duration':
			return 'a duration (h:mm:ss, or seconds)';
		case 'date':
			return 'a date (YYYY-MM-DD)';
		case 'datetime':
			return 'a date and time (YYYY-MM-DDTHH:MM)';
		case 'check':
			return 'a check (true or false)';
		case 'choice':
			return 'a choice (its text)';
		case 'choices':
			return 'choices (an array of their texts)';
		case 'link':
			return 'a link (the title or the _id of a row)';
		case 'url':
			return 'a URL';
		case 'email':
			return 'an email address';
		case 'phone':
			return 'a phone number';
		case 'image':
			return "an image: a link to one, an attached file's id, a stored image's id, or an array of them";
		case 'text':
		case 'longtext':
		case 'formula':
			return 'text';
	}
}

function blank(value: unknown): boolean {
	return (
		value === undefined ||
		value === null ||
		(typeof value === 'string' && value.trim() === '') ||
		(Array.isArray(value) && value.length === 0)
	);
}

function readable(field: FieldDef, value: unknown): boolean {
	if (field.type === 'check' && typeof value === 'string') {
		return parseCheck(value) !== null;
	}
	if (field.type === 'link') {
		return typeof value === 'string' || typeof value === 'number';
	}
	if (field.type === 'choices' && Array.isArray(value)) {
		return value.every((name) => typeof name === 'string' || typeof name === 'number');
	}
	return coerce(field, value) !== null;
}

function linkValue(ws: Workspace, field: FieldDef, value: unknown): unknown {
	if (field.type !== 'link' || field.target === null || blank(value)) {
		return value;
	}
	return findTitled(ws, field.target, String(value), `, which "${field.name}" links to`);
}

// Fetching stores bytes, whatever the call ends with: a call fetches this many links at most.
const MAX_FETCHES = 50;

// A retype fetches every link of a column, within the account's fetch budget.
const MAX_RETYPE_FETCHES = 300;

const FETCH_PROBLEMS: Record<IngestProblem, string> = {
	scheme: 'only http and https links are fetched',
	address: 'it points to a private address',
	timeout: 'it took too long to answer',
	network: 'it could not be reached',
	status: 'it answered with an error',
	size: 'it is over 10 MB',
	'not-an-image': 'it is not a JPEG, PNG, WebP, GIF or AVIF image',
	'too-many-pixels': 'it has over 40 million pixels',
	full: "the account's image storage is full",
	'not-yours': 'only the owner of the table or an editor may add images to it',
	busy: 'too many images were fetched this minute; try again in a minute'
};

function refuse(message: string): never {
	throw new ToolError(message);
}

function imageHostOf(ctx: ToolContext): ImageHost {
	if (ctx.images === undefined) {
		throw new ToolError('images cannot be added from here');
	}
	return ctx.images;
}

// Vision reads 5 MB of base64 and no AVIF.
const MAX_SHOWN_BYTES = 3_700_000;

/** Links, attached files and stored ids given for image fields, as the images they name; any one that fails refuses the call. */
async function storedImages(
	ctx: ToolContext,
	table: TableDef,
	rows: Record<string, unknown>[],
	where: (index: number) => string
): Promise<Record<string, unknown>[]> {
	const { id: tableId, base: baseId, space } = table;
	type Item = { at: string; given: string; ref: ImageRef | null };
	const wanted: { row: number; field: string; items: Item[] }[] = [];
	for (const [index, values] of rows.entries()) {
		for (const [name, value] of Object.entries(values)) {
			const field = findField(ctx.ws, tableId, name);
			if (field.type !== 'image' || blank(value)) continue;
			const at = `${where(index)}.${JSON.stringify(field.name)}`;
			const given = (Array.isArray(value) ? value : [value]).filter((item) => !blank(item));
			if (given.length > MAX_IMAGES) {
				throw new ToolError(`${at}: a cell holds up to ${MAX_IMAGES} images; nothing was written`);
			}
			const host = imageHostOf(ctx);
			const items = given.map((item): Item => {
				if (typeof item !== 'string') {
					throw new ToolError(
						`${at}: ${JSON.stringify(item)} is not ${expected(field)}; nothing was written`
					);
				}
				const text = item.trim();
				let attached: ImageRef | null;
				try {
					const stored = isImageId(text)
						? (host.fromId(baseId, text) ??
							(space === baseId ? null : host.adopt(baseId, space, text)))
						: null;
					attached = stored ?? host.fromFile(baseId, text);
				} catch (error) {
					if (!(error instanceof IngestFailed)) throw error;
					throw new ToolError(
						`${at}: ${text} was not stored: ${FETCH_PROBLEMS[error.problem]}; nothing was written`
					);
				}
				if (attached !== null) return { at, given: text, ref: attached };
				if (!isImageSource(text)) {
					throw new ToolError(
						`${at}: ${JSON.stringify(item)} is not ${expected(field)}; nothing was written`
					);
				}
				return { at, given: text, ref: null };
			});
			wanted.push({ row: index, field: name, items });
		}
	}

	const links = [
		...new Set(
			wanted.flatMap(({ items }) =>
				items.filter((item) => item.ref === null).map((item) => item.given)
			)
		)
	];
	if (links.length > MAX_FETCHES) {
		throw new ToolError(
			`a call fetches up to ${MAX_FETCHES} image links; split the rest into further calls`
		);
	}
	await askToReach(
		ctx,
		'image',
		links.map((url) => ({ url })),
		refuse
	);
	const fetched =
		links.length === 0
			? new Map<string, ImageRef | IngestFailed>()
			: await ingestAll(links, (url) => imageHostOf(ctx).fromUrl(baseId, url));

	const out = rows.map((values) => ({ ...values }));
	for (const { row, field, items } of wanted) {
		const refs = items.map((item) => {
			const got = item.ref ?? fetched.get(item.given);
			if (got instanceof IngestFailed || got === undefined) {
				const why =
					got instanceof IngestFailed ? FETCH_PROBLEMS[got.problem] : 'it could not be fetched';
				throw new ToolError(
					`${item.at}: ${item.given} was not stored: ${why}; nothing was written`
				);
			}
			return got;
		});
		out[row][field] = imagesValue(refs);
	}
	return out;
}

/** Field names to ids, link texts to row ids, unseen choices added to their field. */
function rowsByName(
	ws: Workspace,
	tableId: string,
	rows: Record<string, unknown>[],
	where: (index: number) => string
): { rows: Record<string, unknown>[]; fieldChanges: Change[]; created: Record<string, string[]> } {
	const fields = ws.fields(tableId);
	const added = new Map<string, string[]>();
	const choiceName = (field: FieldDef, asked: string): string => {
		const made = added.get(field.id) ?? [];
		const known = matchChoice([...field.choices.map((choice) => choice.name), ...made], asked);
		if (known !== undefined) return known;
		added.set(field.id, [...made, asked]);
		return asked;
	};

	const out = rows.map((values, index) => {
		const row: Record<string, unknown> = {};
		for (const [name, value] of Object.entries(values)) {
			const field = findField(ws, tableId, name);
			if (field.type === 'formula') {
				throw new ToolError(
					`${where(index)}.${JSON.stringify(field.name)}: a formula computes its value; leave it out`
				);
			}
			if (cellLength(value) > MAX_CELL) {
				throw new ToolError(
					`${where(index)}.${JSON.stringify(field.name)}: ${cellLength(value)} characters, and a cell holds up to ${MAX_CELL}; nothing was written`
				);
			}
			if (!blank(value) && !readable(field, value)) {
				throw new ToolError(
					`${where(index)}.${JSON.stringify(field.name)}: ${JSON.stringify(value)} is not ${expected(field)}; nothing was written`
				);
			}
			const picked = hasChoices(field.type) ? coerce(field, value) : null;
			if (Array.isArray(picked)) {
				row[field.id] = [...new Set(picked.map((name) => choiceName(field, String(name))))];
			} else if (typeof picked === 'string') {
				row[field.id] = choiceName(field, picked);
			} else {
				row[field.id] = linkValue(ws, field, value);
			}
		}
		return row;
	});

	const fieldChanges = [...added].flatMap(([fieldId, names]) => {
		const field = fields.find((candidate) => candidate.id === fieldId) as FieldDef;
		const choices = [...field.choices];
		for (const name of names) {
			choices.push(nextChoice(choices, name));
		}
		return updateRecord(ws, fieldId, { choices });
	});
	const created = Object.fromEntries(
		[...added].map(([fieldId, names]) => [ws.field(fieldId)?.name ?? fieldId, names])
	);

	return { rows: out, fieldChanges, created };
}

const NEW_CHOICES = z
	.record(z.string(), z.array(z.string()))
	.optional()
	.describe(
		'the choices this call created, by field: check none is a misspelling of one that exists'
	);

function newChoices(created: Record<string, string[]>): { new_choices?: Record<string, string[]> } {
	return Object.keys(created).length === 0 ? {} : { new_choices: created };
}

const FIELD_OUT = z.strictObject({
	id: z.string(),
	name: z.string(),
	type: z.enum(FIELD_TYPES),
	decimals: z.number().optional(),
	grouping: z.boolean().optional(),
	unit: z.string().optional(),
	currency: z.string().optional(),
	min: z.number().optional(),
	max: z.number().optional(),
	step: z.number().optional(),
	seconds: z.boolean().optional(),
	dateStyle: z.enum(DATE_STYLES).optional(),
	result: z.enum(RESULT_TYPES).optional(),
	choices: z
		.array(z.strictObject({ name: z.string(), color: z.enum(DATA_COLORS).optional() }))
		.optional(),
	target: z.string().optional(),
	formula: z.string().optional(),
	description: z.string().optional(),
	lookup: z
		.strictObject({
			provider: PROVIDER,
			near: z.string().optional(),
			nearName: z.string().optional(),
			fields: z.record(z.string(), z.string())
		})
		.optional()
		.describe('it suggests from the provider as it is typed, filling these fields'),
	from: z.string().optional().describe('the path its source fills it from: read-only')
});

function describeField(ws: Workspace, field: FieldDef): z.infer<typeof FIELD_OUT> {
	const out: Record<string, unknown> = { id: field.id, name: field.name, type: field.type };

	for (const key of FORMAT_OF[field.type]) {
		if (field[key] !== null && !(key === 'grouping' && field[key])) out[key] = field[key];
	}
	if (hasChoices(field.type))
		out.choices = field.choices.map((choice) =>
			isDataColor(choice.color) ? { name: choice.name, color: choice.color } : { name: choice.name }
		);
	const target =
		field.type === 'link' && field.target !== null ? ws.table(field.target) : undefined;
	if (target !== undefined) out.target = target.name;
	if (field.type === 'formula' && field.expr !== null)
		out.formula = toDisplay(field.expr, namesIn(ws, ws.table(field.table)?.space ?? field.base));
	if (field.description !== null) out.description = field.description;
	if (field.lookup !== null) {
		const { provider, near, nearName, map } = field.lookup;
		const fields: Record<string, string> = {};
		for (const [output, id] of Object.entries(map)) {
			const target = ws.field(id);
			if (target !== undefined) fields[output] = target.name;
		}
		out.lookup = {
			provider,
			...(near === null ? {} : { near }),
			...(nearName === undefined ? {} : { nearName }),
			fields
		};
	}
	const from = ws.get(field.id)?.data[PATH];
	if (typeof from === 'string' && from !== '') out.from = from;

	return out as z.infer<typeof FIELD_OUT>;
}

const SOURCE = z
	.string()
	.optional()
	.describe('what fills the table: its rows come from there, never added or deleted here');

const WRITE_KEYS = [
	'name',
	'type',
	'unit',
	'currency',
	'min',
	'max',
	'step',
	'target',
	'description',
	'lookup',
	'from'
] as const;

const BRIEF_FIELD = FIELD_OUT.pick(
	Object.fromEntries(WRITE_KEYS.map((key) => [key, true])) as Record<
		(typeof WRITE_KEYS)[number],
		true
	>
).extend({ choices: z.array(z.string()).optional() });

/** A field as a write needs it: no id, colour or display setting. */
function briefField(ws: Workspace, field: FieldDef): z.infer<typeof BRIEF_FIELD> {
	const full = describeField(ws, field);
	const out = Object.fromEntries(
		WRITE_KEYS.flatMap((key) => (full[key] === undefined ? [] : [[key, full[key]]]))
	) as unknown as z.infer<typeof BRIEF_FIELD>;
	if (full.choices !== undefined) out.choices = full.choices.map((choice) => choice.name);
	return out;
}

const VIEW_OUT = z.strictObject({
	id: z.string(),
	name: z.string(),
	type: z.enum(VIEW_TYPES),
	config: z.strictObject({
		hidden: z.array(z.string()).optional(),
		sort: z
			.array(z.strictObject({ field: z.string(), dir: z.enum(['asc', 'desc']) }))
			.nullable()
			.optional(),
		filters: z.array(CONDITION).optional(),
		colors: z.array(COLOR_RULE).optional(),
		totals: z.record(z.string(), z.enum(TOTALS)).optional(),
		tall: z.boolean().optional(),
		fields: z.array(z.string()).optional(),
		match: z.array(z.string()).optional(),
		daily: z.array(z.string()).optional(),
		source: CHOICE_SOURCE.optional(),
		keep: z.boolean().optional(),
		group: fieldOrNull('no groups').optional(),
		title: z.string().optional(),
		show: z.array(z.string()).optional(),
		cover: z.string().optional(),
		kind: z.enum(['bar', 'line']).optional(),
		x: z.string().optional(),
		bucket: z.enum(['day', 'week', 'month']).nullable().optional(),
		agg: z.enum(['count', 'sum', 'avg', 'max', 'min']).optional(),
		y: z.string().optional(),
		color: z.string().optional(),
		rolling: z.number().optional(),
		goal: z.number().optional()
	})
});

export function describeView(ws: Workspace, view: ViewDef): z.infer<typeof VIEW_OUT> {
	const { config } = view;
	const name = (id: string): string => ws.field(id)?.name ?? id;
	const out: z.infer<typeof VIEW_OUT>['config'] = {};

	if (config.source !== undefined && ws.table(config.source.table) !== undefined) {
		const { field, table, name: named, where, count, starts } = config.source;
		out.source = {
			field: name(field),
			table: ws.table(table)?.name ?? table,
			name: name(named),
			...(where && { where: { field: name(where.field), equals: name(where.equals) } }),
			...(count !== undefined && { count: name(count) }),
			...(starts && {
				starts: starts.map((start) => ({ field: name(start.field), from: name(start.from) }))
			})
		};
	}
	for (const key of ['hidden', 'fields', 'match', 'daily', 'show'] as const) {
		const ids = config[key];
		if (ids !== undefined) out[key] = ids.map(name);
	}
	for (const key of ['group', 'title', 'cover', 'x', 'y', 'color'] as const) {
		const id = config[key];
		if (typeof id === 'string') out[key] = name(id);
	}
	// A list with no groups chose it; one with no setting groups on its own.
	if (config.group === null) out.group = null;
	if (config.sort !== undefined)
		out.sort =
			config.sort === null
				? null
				: sortsOf(config).map((key) => ({ ...key, field: name(key.field) }));
	if (config.filters !== undefined && config.filters.length > 0)
		out.filters = config.filters.map((condition) => describeCondition(ws, view, condition));
	if (config.colors !== undefined && config.colors.length > 0)
		out.colors = config.colors.map((rule) => describeColor(ws, view, rule));
	if (config.totals !== undefined && Object.keys(config.totals).length > 0)
		out.totals = Object.fromEntries(
			Object.entries(config.totals).map(([id, total]) => [name(id), total])
		);
	if (config.tall === true) out.tall = true;
	if (typeof config.keep === 'boolean') out.keep = config.keep;
	if (config.kind !== undefined) out.kind = config.kind;
	if (config.bucket !== undefined) out.bucket = config.bucket;
	if (config.agg !== undefined) out.agg = config.agg;
	if (typeof config.rolling === 'number') out.rolling = config.rolling;
	// A goal set for another grouping is not on the chart.
	if (view.type === 'chart') {
		const { goal } = chartSetup(ws.fields(view.table), config, ws.rows(view.table));
		if (goal !== undefined) out.goal = goal;
	}

	return { id: view.id, name: view.name, type: view.type, config: out };
}

function sourceOf(ws: Workspace, tableId: string): { source?: string } {
	const mark = sourceMark(ws.get(tableId));
	return mark === null ? {} : { source: mark.name || 'known to its owner only' };
}

const ID = z.strictObject({ id: z.string() });

const ALL: Tool[] = [
	{
		name: 'list_bases',
		title: TITLES.list_bases,
		description:
			"Every base of the person with its tables: row count, fields (type, choices, link target, unit, description) and views, and today's date where the person is. It is all a write needs, so call it first; describe_base adds formulas, view settings and ids.",
		input: z.strictObject({}),
		output: z.strictObject({
			today: z.string().describe("YYYY-MM-DD on the person's clock"),
			bases: z.array(
				z.strictObject({
					id: z.string(),
					name: z.string(),
					shared: SHARED,
					tables: z.array(
						z.strictObject({
							id: z.string(),
							name: z.string(),
							rows: z.number(),
							source: SOURCE,
							fields: z.array(BRIEF_FIELD),
							views: z.array(z.strictObject({ name: z.string(), type: z.enum(VIEW_TYPES) }))
						})
					)
				})
			)
		}),
		kind: 'read',
		destructive: false,
		idempotent: true,
		run: ({ ws }) => ({
			today: todayIso(personNow()),
			bases: ws.everyBase().map((base) => ({
				id: base.id,
				name: base.name,
				...sharedAs(base),
				tables: ws.tables(base.id).map((table) => ({
					id: table.id,
					name: table.name,
					rows: ws.rows(table.id).length,
					...sourceOf(ws, table.id),
					fields: ws.fields(table.id).map((field) => briefField(ws, field)),
					views: ws.views(table.id).map(({ name, type }) => ({ name, type }))
				}))
			}))
		})
	},
	{
		name: 'describe_base',
		title: TITLES.describe_base,
		description:
			'The full schema of one base: its tables, fields (type, choices, formula, description) and views with their settings, ids included. list_bases already gives what reading and writing rows needs; call this to change a table, field or view.',
		input: z.strictObject({ base: BASE }),
		output: z.strictObject({
			id: z.string(),
			name: z.string(),
			shared: SHARED,
			tables: z.array(
				z.strictObject({
					id: z.string(),
					name: z.string(),
					rows: z.number(),
					source: SOURCE,
					fields: z.array(FIELD_OUT),
					views: z.array(VIEW_OUT)
				})
			)
		}),
		kind: 'read',
		destructive: false,
		idempotent: true,
		run: ({ ws }, { base }: { base?: string }) => {
			const found = findBase(ws, base);
			return {
				id: found.id,
				name: found.name,
				...sharedAs(found),
				tables: ws.tables(found.id).map((table) => ({
					id: table.id,
					name: table.name,
					rows: ws.rows(table.id).length,
					...sourceOf(ws, table.id),
					fields: ws.fields(table.id).map((field) => describeField(ws, field)),
					views: ws.views(table.id).map((view) => describeView(ws, view))
				}))
			};
		}
	},
	{
		name: 'query',
		title: TITLES.query,
		description: `A read-only SQLite SELECT on a base. Each table is a view named like the table, its columns named like its fields: select "Exercise", max("Weight") from "Sets" group by 1. The columns "_id" and "_created" (ms) exist too. Dates are YYYY-MM-DD text (YYYY-MM-DDTHH:MM with a time), checks are 0 or 1, a percent is its points (25 for 25%), a duration is seconds, a choices field is a JSON array of names (read it with json_each), a link reads as the text of the linked row. One page holds at most 200 rows and about 48 KB, text cut at 2,000 characters (cut counts the cells cut); next is the offset of the following page, null on the last. A query stops after ${QUERY_MS} ms: aggregate or filter rather than page through a whole table. Beside SQLite's own functions, these Sheets ones work here as in a formula, dates as YYYY-MM-DD: ${REGISTERED.join(', ')}. TODAY() is the person's day; SQLite's date('now') is not.`,
		input: z.strictObject({
			base: BASE,
			sql: z.string().min(1),
			offset: z
				.number()
				.int()
				.min(0)
				.optional()
				.describe('the next of the previous page, to read the following one')
		}),
		output: z.strictObject({
			columns: z.array(z.string()),
			rows: z.array(
				z.array(
					z.union([
						z.string().describe('text'),
						z.number().describe('a number'),
						z.null().describe('an empty cell')
					])
				)
			),
			next: z.union([
				z.number().describe('the offset of the following page'),
				z.null().describe('this is the last page')
			]),
			cut: z.number()
		}),
		kind: 'read',
		destructive: false,
		idempotent: true,
		run: ({ ws }, { base, sql, offset }: { base?: string; sql: string; offset?: number }) => {
			const found = findBase(ws, base);
			return inWorker(ws, found.id, { kind: 'query', sql, offset: offset ?? 0 }, (message) =>
				elsewhere(ws, found.id, message)
			);
		}
	},
	{
		name: 'add_rows',
		title: TITLES.add_rows,
		description:
			'Adds rows to a table, last unless placed with after or before. Values are given by field name; a choice matches an existing one whatever its case, accents, hyphens or spacing, and one not seen before is added to its field and named in new_choices. A value the field cannot hold refuses the whole call.',
		input: z.strictObject({
			base: BASE,
			table: TABLE,
			rows: z.array(ROW_VALUES).min(1).max(500),
			after: z.string().optional().describe('the "_id" of the row they go right after'),
			before: z.string().optional().describe('the "_id" of the row they go right before')
		}),
		output: z.strictObject({ added: z.array(z.string()), new_choices: NEW_CHOICES }),
		kind: 'write',
		destructive: false,
		idempotent: false,
		run: async (
			ctx,
			input: {
				base?: string;
				table: string;
				rows: Record<string, unknown>[];
				after?: string;
				before?: string;
			}
		) => {
			const { table } = locate(ctx.ws, input.base, input.table);
			const span = rowSpan(ctx.ws, table, input.after, input.before);
			const where = (index: number) => `rows[${index}]`;
			const { rows, fieldChanges, created } = rowsByName(
				ctx.ws,
				table.id,
				await storedImages(ctx, table, input.rows, where),
				where
			);
			const inserted = insertRows(ctx.ws, table.id, rows);
			if (span !== null) {
				const step = (span.to - span.from) / (inserted.ids.length + 1);
				for (const change of inserted.changes) {
					const at = inserted.ids.indexOf(change.id);
					if (at !== -1) change.set[CREATED] = span.from + step * (at + 1);
				}
			}
			ctx.commit({
				summary: words.addRows(rows.length, table.name),
				changes: [...fieldChanges, ...inserted.changes]
			});
			return { added: inserted.ids, ...newChoices(created) };
		}
	},
	{
		name: 'update_rows',
		title: TITLES.update_rows,
		description:
			'Changes existing rows, named by their "_id", which query returns. Only the fields given change; null empties one. A choice matches as in add_rows. updated counts the rows that read differently: 0 when they already did.',
		kind: 'write',
		destructive: true,
		idempotent: true,
		input: z.strictObject({
			base: BASE,
			table: TABLE,
			updates: z
				.array(z.strictObject({ id: z.string(), values: ROW_VALUES }))
				.min(1)
				.max(500)
		}),
		output: z.strictObject({ updated: z.number(), new_choices: NEW_CHOICES }),
		run: async (
			ctx,
			input: {
				base?: string;
				table: string;
				updates: { id: string; values: Record<string, unknown> }[];
			}
		) => {
			const { table } = locate(ctx.ws, input.base, input.table);
			for (const update of input.updates) {
				requireRow(ctx.ws, table, update.id);
			}
			const where = (index: number) => `updates[${index}].values`;
			const { rows, fieldChanges, created } = rowsByName(
				ctx.ws,
				table.id,
				await storedImages(
					ctx,
					table,
					input.updates.map((update) => update.values),
					where
				),
				where
			);
			const changes = altering(
				ctx.ws,
				input.updates.flatMap((update, index) => updateRow(ctx.ws, update.id, rows[index]))
			);
			const updated = new Set(changes.filter((change) => change.kind === 'row').map(({ id }) => id))
				.size;
			// A row may already hold a choice its field had lost: the field still takes it back.
			if (fieldChanges.length + changes.length > 0) {
				ctx.commit({
					summary: words.changeRows(updated, table.name),
					changes: [...fieldChanges, ...changes]
				});
			}
			return { updated, ...newChoices(created) };
		}
	},
	{
		name: 'delete_rows',
		title: TITLES.delete_rows,
		description:
			'Deletes rows named by their "_id", which query returns: find and check them first. The person can undo it.',
		input: z.strictObject({
			base: BASE,
			table: TABLE,
			ids: z.array(z.string()).min(1).max(1000)
		}),
		output: z.strictObject({ deleted: z.number() }),
		kind: 'write',
		destructive: true,
		idempotent: true,
		run: (ctx, input: { base?: string; table: string; ids: string[] }) => {
			const { table } = locate(ctx.ws, input.base, input.table);
			const ids = [...new Set(input.ids)];
			for (const id of ids) {
				requireRow(ctx.ws, table, id);
			}
			ctx.commit({
				summary: words.deleteRows(ids.length, table.name),
				changes: deleteRecords(ctx.ws, ids)
			});
			return { deleted: ids.length };
		}
	},
	{
		name: 'create_base',
		title: TITLES.create_base,
		description: 'Creates an empty base, to fill with create_table afterwards.',
		input: z.strictObject({ name: z.string().min(1) }),
		output: ID,
		kind: 'write',
		destructive: false,
		idempotent: false,
		run: (ctx, { name }: { name: string }) => {
			const trimmed = givenName(name, 'base');
			const made = createBase(ctx.ws, trimmed);
			ctx.commit({ summary: words.newBase(trimmed), changes: made.changes });
			return { id: made.id };
		}
	},
	{
		name: 'create_table',
		title: TITLES.create_table,
		description:
			'Creates a table with its fields, formulas included, and its Grid and Entry views. A formula may read any other field of the table that is not itself a formula listed after it. Table names are unique in a base, field names in a table.',
		kind: 'write',
		destructive: false,
		idempotent: false,
		input: z.strictObject({
			base: BASE.optional().describe(
				'name or id of the base; leave it out for the default base, unless the person names one'
			),
			name: z.string().min(1),
			fields: z.array(FIELD).min(1)
		}),
		output: z.strictObject({ id: z.string(), base: z.string(), entry: z.string(), alike: ALIKE }),
		run: async (ctx, input: { base?: string; name: string; fields: FieldInput[] }) => {
			const base =
				input.base === undefined
					? homeBase(ctx.ws, names)
					: { id: findBase(ctx.ws, input.base).id, changes: [] };
			const where = ctx.ws.base(base.id)?.name ?? base.id;
			const name = freeName(ctx.ws.tables(base.id), input.name, 'table', where);
			const near = alike(ctx.ws.tables(base.id), name);
			const seen: { id: string; name: string }[] = [];
			for (const [index, field] of input.fields.entries()) {
				const free = freeName(seen, field.name, 'field', `"${name}"`);
				near.push(...alike(seen, free));
				seen.push({ id: `fields[${index}]`, name: free });
			}
			const specs = input.fields
				.filter((field) => field.type !== 'formula')
				.map((field) => fieldSpec(ctx.ws, base.id, field));
			const made = createTable(ctx.ws, base.id, name, specs, () => defaultViews(names));
			const changes = [...base.changes, ...made.changes];
			ctx.commit({
				summary: words.newTable(name),
				changes: [
					...changes,
					...(await formulaFields(ctx.ws, changes, base.id, made.id, input.fields))
				]
			});
			ctx.made?.add(made.id);
			const entry = ctx.ws.views(made.id).find((view) => view.type === 'entry')!;
			return { id: made.id, base: base.id, entry: entry.id, ...likeness(near) };
		}
	},
	{
		name: 'add_field',
		title: TITLES.add_field,
		description:
			'Adds a field to a table, a computed one (formula) included, last unless a position is given. SQLite checks a formula first. Field names are unique in a table.',
		input: FIELD.extend({
			base: BASE,
			table: TABLE,
			position: z
				.number()
				.int()
				.min(1)
				.optional()
				.describe('where it goes among the fields, 1 for first'),
			lookup: LOOKUP_SET.optional()
		}),
		output: ID.extend({ alike: ALIKE }),
		kind: 'write',
		destructive: false,
		idempotent: false,
		run: async (
			ctx,
			input: FieldInput & {
				base?: string;
				table: string;
				position?: number;
				lookup?: LookupInput;
			}
		) => {
			const { base, table } = locate(ctx.ws, input.base, input.table);
			const name = freeName(ctx.ws.fields(table.id), input.name, 'field', table.name);
			const near = alike(ctx.ws.fields(table.id), name);
			const { position, lookup, ...field } = input;
			const spec = fieldSpec(ctx.ws, base.id, { ...field, name }, table.id);
			if (lookup !== undefined)
				spec.lookup = lookupSpec(ctx, table.id, spec.type, lookup) ?? NO_LOOKUP;
			if (spec.expr != null) {
				await validateFormula(ctx.ws, table.id, spec.expr);
			}
			const made = addField(
				ctx.ws,
				table.id,
				spec,
				position === undefined ? undefined : position - 1
			);
			ctx.commit({
				summary: words.newField(name, table.name),
				changes: made.changes
			});
			return { id: made.id, ...likeness(near) };
		}
	},
	{
		name: 'update_field',
		title: TITLES.update_field,
		description:
			'Renames a field, or changes its type, format, choices, formula or description; rename_choices and add_choices change a choice without sending the list. A new type or scale converts every value; `lost` counts those it cannot hold, now empty. A field becoming image fetches the image each link in its values names.',
		kind: 'write',
		destructive: true,
		idempotent: true,
		input: z.strictObject({
			base: BASE,
			table: TABLE,
			field: z.string().describe('name or id of the field'),
			name: z.string().min(1).optional(),
			type: TYPE.optional(),
			...FORMAT,
			target: z.string().optional().describe('for a field becoming a link: the linked table'),
			choices: CHOICES.optional().describe(
				`every choice, in order: a name, or {name, color} to set its colour (${DATA_COLORS.join(', ')}); a name alone keeps the colour it has; one matching an existing choice whatever its case, accents, hyphens or spacing is that choice, and a new spelling renames it, rows and view filters included; one left out is removed`
			),
			rename_choices: z
				.record(z.string(), z.string().min(1))
				.optional()
				.describe('old name to new, rows and view filters following; instead of choices'),
			add_choices: CHOICES.optional().describe('choices to add at the end; instead of choices'),
			formula: z.string().optional(),
			description: z.string().optional(),
			fill: z
				.strictObject({
					prompt: z
						.string()
						.min(1)
						.describe(
							'what to write for each row, other fields named in braces: IMDb rating of {Title}'
						),
					web: z.boolean().optional().describe('search the web for each value'),
					new_rows: z.boolean().optional().describe('fill rows added from now on, on their own')
				})
				.nullable()
				.optional()
				.describe(
					'have a model fill this field per row from a prompt; the person fills its empty cells from the column menu. null turns it off'
				),
			lookup: LOOKUP_SET.optional()
		}),
		output: z.strictObject({
			updated: z.string(),
			lost: z.number(),
			renamed_choices: z
				.record(z.string(), z.string())
				.optional()
				.describe('choices now spelled anew, old to new, in rows too: check each was meant'),
			formulas_to_check: z
				.array(z.string())
				.optional()
				.describe('formula fields and views still comparing with an old spelling: rewrite each')
		}),
		run: async (
			ctx,
			input: FormatInput & {
				base?: string;
				table: string;
				field: string;
				name?: string;
				type?: FieldDef['type'];
				target?: string;
				choices?: ChoiceInput[];
				rename_choices?: Record<string, string>;
				add_choices?: ChoiceInput[];
				formula?: string;
				description?: string;
				fill?: { prompt: string; web?: boolean; new_rows?: boolean } | null;
				lookup?: LookupInput;
			}
		) => {
			const { base, table } = locate(ctx.ws, input.base, input.table);
			const field = findField(ctx.ws, table.id, input.field);
			const type = input.type ?? field.type;
			const set: Record<string, Value> = {};
			if (input.name !== undefined)
				set.name = freeName(ctx.ws.fields(table.id), input.name, 'field', table.name, field.id);
			if (input.description !== undefined) set.description = input.description;
			if (input.fill !== undefined) set.fill = fillSet(ctx.ws, field, type, input.fill);
			if (input.lookup !== undefined)
				set.lookup =
					lookupSpec(ctx, table.id, type, input.lookup, field.id, field.lookup) ?? NO_LOOKUP;
			let expr: string | null = null;
			if (input.formula !== undefined) {
				if (type !== 'formula') throw new ToolError(`"${field.name}" is not a computed field`);
				expr = storedFormula(ctx.ws, table.id, input.formula, field.id);
				await validateFormula(ctx.ws, table.id, expr);
				set.expr = expr;
			}

			const renamed = new Map<string, string>();
			// A field retyped away from choices keeps its old list: nothing in it is there to rename.
			const previous = hasChoices(field.type) ? field.choices : [];
			let choices =
				input.choices === undefined ? undefined : choicesOf(input.choices, previous, renamed);
			if (input.rename_choices !== undefined || input.add_choices !== undefined) {
				if (choices !== undefined)
					throw new ToolError('give choices, or rename_choices and add_choices');
				if (!hasChoices(type)) throw new ToolError(`"${field.name}" has no choices`);
				choices = editedChoices(
					previous,
					input.rename_choices ?? {},
					input.add_choices ?? [],
					renamed
				);
			}
			if (renamed.size > 0 && type !== field.type)
				throw new ToolError('rename choices and change the type in two calls');
			if (renamed.size > 0 && hasPath(ctx.ws.get(field.id)))
				throw new ToolError(
					`"${field.name}" is filled by its link, which would write the old spelling back: give its choices as spelled (${previous.map((choice) => choice.name).join(', ')})`
				);

			const format = formatOf(type, input, field);
			const reformat = FORMAT_OF[type].some((key) => input[key] !== undefined);
			let converted: { changes: Change[]; lost: number } = { changes: [], lost: 0 };
			if (type !== field.type || reformat) {
				if (type === 'formula' && expr === null && field.type !== 'formula')
					throw new ToolError('a formula field needs formula');
				if (type === 'link' && input.target === undefined && field.type !== 'link')
					throw new ToolError('a link field needs target');
				const computed =
					field.type === 'formula' && field.expr !== null
						? new Map(
								[...(await frozenValues(ctx.ws, base.id, table.id, field.expr))].map(
									([row, value]) => [row, { [field.id]: value }]
								)
							)
						: undefined;
				let fetched: Map<string, ImageRef> | undefined;
				if (type === 'image' && field.type !== 'image') {
					const links = imageLinksOf(ctx.ws, field.id);
					if (links.length > MAX_RETYPE_FETCHES) {
						throw new ToolError(
							`"${field.name}" holds ${links.length} links; a retype to image fetches up to ${MAX_RETYPE_FETCHES}`
						);
					}
					const host = links.length === 0 ? null : imageHostOf(ctx);
					await askToReach(
						ctx,
						'image',
						links.map((url) => ({ url })),
						refuse
					);
					fetched = new Map();
					if (host !== null) {
						for (const [link, got] of await ingestAll(links, (url) =>
							host.fromUrl(table.base, url)
						)) {
							if (got instanceof IngestFailed && got.problem === 'busy') {
								throw new ToolError(`"${field.name}" was not converted: ${FETCH_PROBLEMS.busy}`);
							}
							if (!(got instanceof IngestFailed)) fetched.set(link, got);
						}
					}
				}
				converted = retypeField(
					ctx.ws,
					field.id,
					{
						type,
						fetched,
						...format,
						target:
							input.target === undefined
								? field.target
								: linkTarget(ctx.ws, base.id, input.target).id,
						expr: expr ?? field.expr,
						choices,
						checkWords: { yes: fieldWords.yes, no: fieldWords.no }
					},
					computed
				);
			}
			// A retype's own field change already holds the given choices plus those found in values.
			if (choices !== undefined && (converted.changes.length === 0 || renamed.size > 0))
				set.choices = choices;
			const changes = altering(ctx.ws, [
				...converted.changes,
				...updateRecord(ctx.ws, field.id, set),
				...respellChoices(ctx.ws, field, renamed)
			]);
			if (changes.length === 0) throw unchanged(`"${field.name}"`);
			const stale = formulasSaying(ctx.ws, field, renamed.keys());
			ctx.commit({ summary: words.changeField(field.name, table.name), changes });
			return {
				updated: field.id,
				lost: converted.lost,
				...(renamed.size === 0 ? {} : { renamed_choices: Object.fromEntries(renamed) }),
				...(stale.length === 0 ? {} : { formulas_to_check: stale })
			};
		}
	},
	{
		name: 'create_view',
		title: TITLES.create_view,
		description:
			'Adds a view to a table: grid (the spreadsheet), entry (fast input on a phone, prefilled from the last row with the same match values), list (grouped cards) or chart (bars or a line of an aggregate).',
		kind: 'write',
		destructive: false,
		idempotent: false,
		input: z.strictObject({
			base: BASE,
			table: TABLE,
			name: z.string().min(1),
			type: z.enum(VIEW_TYPES),
			config: VIEW_CONFIG.optional().describe(
				'leave it out for a default view: the app picks the fields, as when the person adds one'
			)
		}),
		output: ID,
		run: async (
			ctx,
			input: {
				base?: string;
				table: string;
				name: string;
				type: (typeof VIEW_TYPES)[number];
				config?: z.infer<typeof VIEW_CONFIG>;
			}
		) => {
			const { table } = locate(ctx.ws, input.base, input.table);
			const name = givenName(input.name, 'view');
			const config = viewConfig(ctx.ws, table.id, input.config ?? {});
			if (input.type === 'entry' && config.fields !== undefined) {
				config.fields = [...new Set([...config.fields, ...handFilled(ctx.ws, table.id)])];
			}
			await validateConditions(ctx.ws, table.id, config);
			const made = createView(ctx.ws, table.id, {
				name,
				type: input.type,
				config:
					input.type === 'chart' && config.goal !== undefined
						? chartPatch(
								ctx.ws.fields(table.id),
								config,
								{ goal: config.goal },
								ctx.ws.rows(table.id)
							)
						: config
			});
			ctx.commit({
				summary: words.newView(name, table.name),
				changes: made.changes
			});
			return { id: made.id };
		}
	},
	{
		name: 'delete',
		title: TITLES.delete,
		description:
			'Deletes a base, table, field or view by its id. A base goes with its tables, a table with its rows; the person can restore them. The last base stays.',
		input: z.strictObject({ base: BASE, id: z.string() }),
		output: z.strictObject({ deleted: z.string() }),
		kind: 'write',
		destructive: true,
		idempotent: true,
		run: (ctx, input: { base?: string; id: string }) => {
			const { base, rec } = byId(ctx.ws, input.base, input.id);
			if (rec === undefined || !['base', 'table', 'field', 'view'].includes(rec.kind)) {
				if (rec?.kind === 'row') {
					throw new ToolError(`${input.id} is a row; delete_rows deletes rows`);
				}
				throw new ToolError(
					`no base, table, field or view ${input.id} in ${base.name}; describe_base gives the ids`
				);
			}
			if (rec.kind === 'base' && base.role === null && ctx.ws.bases().length === 1) {
				throw new ToolError(
					`${base.name} is the last base, and it stays; delete its tables instead`
				);
			}
			const name = typeof rec.data.name === 'string' ? rec.data.name : rec.id;
			const summary =
				rec.kind === 'base'
					? words.deleteBase(name)
					: rec.kind === 'table'
						? words.deleteTable(name)
						: rec.kind === 'field'
							? words.deleteField(name)
							: words.deleteView(name);
			ctx.commit({
				summary,
				changes: deleteRecords(ctx.ws, [rec.id])
			});
			return { deleted: rec.id };
		}
	},
	{
		name: 'rename',
		title: TITLES.rename,
		description:
			'Renames a base, a table or a view by its id; update_field renames a field. Table names are unique in a base.',
		input: z.strictObject({ base: BASE, id: z.string(), name: z.string().min(1) }),
		output: z.strictObject({ renamed: z.string() }),
		kind: 'write',
		destructive: true,
		idempotent: true,
		run: (ctx, input: { base?: string; id: string; name: string }) => {
			const { base, rec } = byId(ctx.ws, input.base, input.id);
			if (rec?.kind === 'field') {
				throw new ToolError(`${input.id} is a field; update_field renames fields`);
			}
			if (rec === undefined || !['base', 'table', 'view'].includes(rec.kind)) {
				throw new ToolError(
					`no base, table or view ${input.id} in ${base.name}; describe_base gives the ids`
				);
			}
			const name =
				rec.kind === 'table'
					? freeName(ctx.ws.tables(base.id), input.name, 'table', base.name, rec.id)
					: givenName(input.name, rec.kind);
			const before = typeof rec.data.name === 'string' ? rec.data.name : rec.id;
			const summary =
				rec.kind === 'base'
					? words.renameBase(before, name)
					: rec.kind === 'table'
						? words.renameTable(before, name)
						: words.renameView(before, name);
			if (name === before) throw unchanged(`"${before}"`);
			ctx.commit({
				summary,
				changes: updateRecord(ctx.ws, rec.id, { name })
			});
			return { renamed: rec.id };
		}
	},
	{
		name: 'duplicate',
		title: TITLES.duplicate,
		description:
			'Copies a table with its fields, views and rows; or, given field, view or rows, that field with its values, that view with its settings, or those rows, each copy placed right after what it copies.',
		input: z.strictObject({
			base: BASE,
			table: TABLE,
			field: z.string().optional().describe('name or id of the field to copy'),
			view: z.string().optional().describe('name or id of the view to copy'),
			rows: z.array(z.string()).optional().describe('ids of the rows to copy, from _id'),
			name: z
				.string()
				.min(1)
				.optional()
				.describe('the name of a copied table, field or view; "<name> copy" when left out')
		}),
		output: z.strictObject({
			created: z.string().optional(),
			added: z.array(z.string()).optional()
		}),
		kind: 'write',
		destructive: false,
		idempotent: false,
		run: (
			ctx,
			input: {
				base?: string;
				table: string;
				field?: string;
				view?: string;
				rows?: string[];
				name?: string;
			}
		) => {
			const { base, table } = locate(ctx.ws, input.base, input.table);
			if (input.rows !== undefined) {
				const id = input.rows.find((row) => {
					const rec = ctx.ws.live(row);
					return rec?.kind !== 'row' || rec.parent !== table.id;
				});
				if (id !== undefined) throw new ToolError(`no row ${id} in ${table.name}`);
				const made = duplicateRows(ctx.ws, table.id, input.rows);
				ctx.commit({ summary: words.addRows(made.ids.length, table.name), changes: made.changes });
				return { added: made.ids };
			}
			if (input.field !== undefined) {
				const field = findField(ctx.ws, table.id, input.field);
				const fields = ctx.ws.fields(table.id);
				const name =
					input.name === undefined
						? numberedName(
								fields.map((other) => other.name),
								names.copy(field.name)
							)
						: freeName(fields, input.name, 'field', table.name);
				const made = duplicateField(ctx.ws, field.id, name);
				ctx.commit({ summary: words.newField(name, table.name), changes: made.changes });
				return { created: made.id };
			}
			if (input.view !== undefined) {
				const view = findView(ctx.ws, table, input.view);
				const name = givenName(input.name ?? names.copy(view.name), 'view');
				const made = duplicateView(ctx.ws, view.id, name);
				ctx.commit({ summary: words.newView(name, table.name), changes: made.changes });
				return { created: made.id };
			}
			const tables = ctx.ws.tables(base.id);
			const name =
				input.name === undefined
					? numberedName(
							tables.map((other) => other.name),
							names.copy(table.name)
						)
					: freeName(tables, input.name, 'table', base.name);
			const made = duplicateTable(ctx.ws, table.id, name);
			ctx.commit({ summary: words.newTable(name), changes: made.changes });
			return { created: made.id };
		}
	},
	{
		name: 'update_view',
		title: TITLES.update_view,
		description:
			'Changes a view: its name, or its settings (filters of a grid, list or chart; sort, colour rules, totals and hidden fields of a grid; the fields of an entry, a list or a chart; what an entry keeps for the day and where its options come from). Only the settings given change, a list given whole; null clears a sort, the filters, the colours or the totals.',
		input: z.strictObject({
			base: BASE,
			table: TABLE,
			view: z.string().describe('name or id of the view'),
			name: z.string().min(1).optional(),
			config: VIEW_CONFIG.optional()
		}),
		output: z.strictObject({ updated: z.string() }),
		kind: 'write',
		destructive: true,
		idempotent: true,
		run: async (
			ctx,
			input: {
				base?: string;
				table: string;
				view: string;
				name?: string;
				config?: z.infer<typeof VIEW_CONFIG>;
			}
		) => {
			const { table } = locate(ctx.ws, input.base, input.table);
			const view = findView(ctx.ws, table, input.view);
			const set: Record<string, Value> = {};
			if (input.name !== undefined) set.name = givenName(input.name, 'view');
			if (input.config !== undefined) {
				const config = viewConfig(ctx.ws, table.id, input.config);
				await validateConditions(ctx.ws, table.id, config);
				const next =
					view.type === 'chart'
						? chartPatch(ctx.ws.fields(table.id), view.config, config, ctx.ws.rows(table.id))
						: { ...view.config, ...config };
				// As by hand: filling another field leaves "last time" on what it is read on.
				if (view.type === 'entry' && config.fields !== undefined) {
					next.match ??= defaultMatch(
						entryFields(ctx.ws.fields(table.id), view.config),
						ctx.ws.rows(table.id)
					);
				}
				set.config = next as Value;
			}
			const changes = altering(ctx.ws, updateRecord(ctx.ws, view.id, set));
			if (changes.length === 0) throw unchanged(`"${view.name}"`);
			ctx.commit({ summary: words.changeView(view.name, table.name), changes });
			return { updated: view.id };
		}
	},
	{
		name: 'import_file',
		title: TITLES.import_file,
		description:
			'Imports an attached file (CSV, TSV, Excel, JSON) whole: into a new table named `name`, or appended to an existing `table`, its columns matched to fields by name. A Torsel backup restores its bases.',
		input: z.strictObject({
			file: z.string().describe('id of the attached file'),
			base: BASE.optional().describe(
				'name or id of the base; leave it out for the default base, unless the person names one'
			),
			table: TABLE.optional().describe('an existing table to append the rows to'),
			name: z.string().min(1).optional().describe('the new table, when not appending')
		}),
		output: z.strictObject({
			restored: z
				.number()
				.optional()
				.describe('records of the backup that changed something: 0 when all was already so'),
			kept: z
				.number()
				.optional()
				.describe(
					'records left, in whole or in part, as they are now, for only the source of their linked table writes them: tell the person'
				),
			added: z.number().optional(),
			unread: z.number().optional(),
			tooLong: z.number().optional().describe(`values over ${MAX_CELL} characters, left out`),
			id: z.string().optional(),
			base: z.string().optional(),
			rows: z.number().optional()
		}),
		kind: 'write',
		destructive: true,
		idempotent: false,
		run: (ctx, input: { file: string; base?: string; table?: string; name?: string }) => {
			const sheet = ctx.sheet?.(input.file) ?? null;
			if (sheet === null) {
				throw new ToolError(`no attached file ${input.file} that reads as a table`);
			}
			if (sheet.kind === 'backup') {
				// As the import screen does: a linked table comes back as a table of the person's own.
				const get = (id: string): Rec | undefined => ctx.ws.get(id);
				let kept = 0;
				const changes = restoreChanges(ctx.ws, sheet.records).flatMap((change) => {
					const refused = lockedKeys(get, ctx.actor, change, Object.keys(change.set));
					if (refused.some((key) => key !== MARK && key !== PATH)) kept += 1;
					return allowed(get, ctx.actor, change) ?? [];
				});
				if (changes.length > 0) ctx.commit({ summary: words.restore(sheet.name), changes });
				return { restored: changes.length, ...(kept === 0 ? {} : { kept }) };
			}
			const columns = guessColumns(sheet.rows, names);
			if (input.table !== undefined) {
				const { table } = locate(ctx.ws, input.base, input.table);
				const targets = guessTargets(columns, ctx.ws.fields(table.id));
				const made = appendRows(ctx.ws, names, table.id, sheet.rows, columns, targets);
				ctx.commit({
					summary: words.importRows(made.count, table.name),
					changes: made.changes
				});
				return { added: made.count, unread: made.unread, tooLong: made.long };
			}
			const base =
				input.base === undefined
					? homeBase(ctx.ws, names)
					: { id: findBase(ctx.ws, input.base).id, changes: [] };
			const tables = ctx.ws.tables(base.id);
			const name =
				input.name === undefined
					? numberedName(
							tables.map((table) => table.name),
							sheet.name.replace(/\.[^.]+$/u, '')
						)
					: freeName(tables, input.name, 'table', ctx.ws.base(base.id)?.name ?? base.id);
			const made = importTable(ctx.ws, names, base.id, name, sheet.rows, columns);
			ctx.commit({
				summary: words.newTableFrom(name, sheet.name),
				changes: [...base.changes, ...made.changes]
			});
			return { id: made.id, base: base.id, rows: sheet.rows.length - 1, tooLong: made.long };
		}
	},
	{
		name: 'ask',
		title: TITLES.ask,
		description:
			'Asks them a question they answer by tapping one of 2 to 4 options, and ends your reply: the answer is their next message, which may be none of them. Only when the answer changes what you write, and write nothing that depends on it before.',
		input: z.strictObject({
			question: z.string().min(1).max(200),
			options: z.array(z.string().min(1).max(60)).min(2).max(4),
			many: z
				.string()
				.min(1)
				.max(30)
				.optional()
				.describe(
					'only when several options can be chosen: the label of the button that answers, naming what it does ("Create the table")'
				)
		}),
		output: z.strictObject({ asked: z.literal(true) }),
		kind: 'screen',
		destructive: false,
		idempotent: true,
		run: () => ({ asked: true })
	},
	{
		name: 'open',
		title: TITLES.open,
		description:
			'Shows the person a table (and one of its views), their home page with every table, or the settings page: one they ask to see, or a table you just made. A table you just made opens on its entry view, where they log: naming its chart opens the entry view, as naming no view of an empty table does. The result names the view on screen. Never the screen already open.',
		input: z.strictObject({
			table: z.string().optional().describe('name or id of the table'),
			view: z.string().optional().describe('name or id of one of its views'),
			page: z.enum(['home', 'settings']).optional()
		}),
		output: z.strictObject({ shown: z.string(), view: z.string().optional() }),
		kind: 'screen',
		destructive: false,
		idempotent: true,
		run: (ctx, input: { table?: string; view?: string; page?: 'home' | 'settings' }) => {
			if (input.table === undefined) {
				ctx.show?.({ kind: input.page ?? 'home' });
				return { shown: input.page ?? 'home' };
			}
			const table = resolve(
				ctx.ws.everyBase().flatMap((base) => ctx.ws.tables(base.id)),
				input.table,
				'table',
				''
			);
			let view = input.view === undefined ? undefined : findView(ctx.ws, table, input.view);
			// A new tracker or an empty table opens where a row is typed, not on a near-empty chart.
			const empty = ctx.ws.rows(table.id).length === 0;
			if (
				view === undefined ? empty : view.type === 'chart' && (empty || ctx.made?.has(table.id))
			) {
				view = ctx.ws.views(table.id).find((candidate) => candidate.type === 'entry') ?? view;
			}
			ctx.show?.({ kind: 'open', table: table.id, view: view?.id ?? null });
			return { shown: table.id, view: view?.name };
		}
	},
	{
		name: 'export',
		title: TITLES.export,
		description: 'Downloads a backup of every base to the person’s device, as Settings does.',
		input: z.strictObject({}),
		output: z.strictObject({ downloading: z.boolean() }),
		kind: 'screen',
		destructive: false,
		idempotent: true,
		run: (ctx) => {
			ctx.show?.({ kind: 'export' });
			return { downloading: true };
		}
	},
	{
		name: 'export_table',
		title: TITLES.export_table,
		description:
			"Downloads a table to the person's device as a CSV file, as its menu's Export as CSV does: the fields, sort and filter of a grid view, the first grid when no view is given.",
		input: z.strictObject({
			table: z.string().describe('name or id of the table'),
			view: z.string().optional().describe('name or id of one of its grid views')
		}),
		output: z.strictObject({ downloading: z.string() }),
		kind: 'screen',
		destructive: false,
		idempotent: true,
		run: (ctx, input: { table: string; view?: string }) => {
			const table = resolve(
				ctx.ws.everyBase().flatMap((base) => ctx.ws.tables(base.id)),
				input.table,
				'table',
				''
			);
			const view = input.view === undefined ? undefined : findView(ctx.ws, table, input.view);
			if (view !== undefined && view.type !== 'grid') {
				throw new ToolError(`"${view.name}" is not a grid view; give a grid view or none`);
			}
			ctx.show?.({ kind: 'csv', table: table.id, view: view?.id ?? null });
			return { downloading: table.id };
		}
	},
	{
		name: 'move',
		title: TITLES.move,
		description:
			'Moves one thing. With to, a table to another base, last there: its rows, links and sharing stay. Else to a position, 1 for first: a field among the fields of its table, a view among the tabs of its table, a table among the tables of its base, or, given base alone, that base among the bases.',
		input: z.strictObject({
			base: BASE,
			table: TABLE.optional(),
			field: z.string().optional().describe('name or id of the field to move'),
			view: z.string().optional().describe('name or id of the view to move'),
			to: z.string().optional().describe('name or id of the base the table goes to'),
			position: z.number().int().min(1).optional()
		}),
		output: z.strictObject({
			moved: z.string(),
			position: z.number(),
			name: z.string().optional().describe('the new name of a table whose own was taken there')
		}),
		kind: 'write',
		destructive: false,
		idempotent: true,
		run: (
			ctx,
			input: {
				base?: string;
				table?: string;
				field?: string;
				view?: string;
				to?: string;
				position?: number;
			}
		) => {
			const inTable = input.field !== undefined || input.view !== undefined;
			if (input.field !== undefined && input.view !== undefined) {
				throw new ToolError('give field or view, one of them');
			}
			if (input.table === undefined && (inTable || input.to !== undefined)) {
				throw new ToolError('give the table');
			}
			if (input.to !== undefined && inTable) {
				throw new ToolError('to moves a table: give it without field or view');
			}
			if ((input.to === undefined) === (input.position === undefined)) {
				throw new ToolError('give position or to, one of them');
			}
			const found = input.table === undefined ? undefined : locate(ctx.ws, input.base, input.table);
			const own = (base: BaseDef): BaseDef => {
				if (base.role !== null) {
					throw new ToolError(`${base.name} holds a table shared with the person, and stays put`);
				}
				return base;
			};
			const place = (ids: string[], id: string): { position: number; changes: Change[] } => {
				const to = Math.min(input.position as number, ids.length) - 1;
				return {
					position: to + 1,
					changes: reorder(ctx.ws, shifted(ids, id, to - ids.indexOf(id)))
				};
			};

			if (found !== undefined && input.to !== undefined) {
				own(found.base);
				const space = own(findBase(ctx.ws, input.to));
				const { table } = found;
				const { name, changes } = moveTable(ctx.ws, table.id, space.id);
				if (changes.length > 0) {
					ctx.commit({ summary: words.moveTable(table.name, space.name), changes });
				}
				const at = changes.length > 0 ? ctx.ws.tables(space.id) : ctx.ws.tables(table.space);
				const position = at.findIndex((item) => item.id === table.id) + 1;
				return { moved: table.id, position, ...(name !== table.name && { name }) };
			}

			let moved: { id: string; name: string };
			let ids: string[];
			let summary: (name: string) => string;
			if (found === undefined) {
				const base = own(findBase(ctx.ws, input.base));
				[moved, ids, summary] = [base, ctx.ws.bases().map((item) => item.id), words.moveBase];
			} else if (!inTable) {
				own(found.base);
				moved = found.table;
				ids = ctx.ws.tables(found.base.id).map((item) => item.id);
				summary = words.moveTablePlace;
			} else {
				const { table } = found;
				const field = input.field;
				moved =
					field === undefined
						? findView(ctx.ws, table, input.view as string)
						: findField(ctx.ws, table.id, field);
				ids = (field === undefined ? ctx.ws.views(table.id) : ctx.ws.fields(table.id)).map(
					(item) => item.id
				);
				const word = field === undefined ? words.moveView : words.moveField;
				summary = (name) => word(name, table.name);
			}
			const placed = place(ids, moved.id);
			if (placed.changes.length > 0) {
				ctx.commit({ summary: summary(moved.name), changes: placed.changes });
			}
			return { moved: moved.id, position: placed.position };
		}
	},
	{
		name: 'lookup',
		title: TITLES.lookup,
		description: `Real things matching a name, from open data: places (OpenStreetMap), address (street addresses: the French national base, OpenStreetMap elsewhere), foods (the French Ciqual table and packaged products, per 100 g), books (Open Library), films (Wikidata). Each comes with what it holds (${OUTPUTS}). Use it to add one by name: write the values of the right one, in the fields the table's lookup names. Give table, so that they come in the language it is written in. An empty list means nothing was found or the provider did not answer.`,
		input: z.strictObject({
			provider: PROVIDER,
			query: z.string().min(2).max(MAX_QUERY).describe('the name, or a barcode for a food'),
			near: z
				.string()
				.optional()
				.describe(
					'places and address only: "latitude,longitude" to prefer results around, such as a field\'s own near'
				),
			base: BASE,
			table: z.string().optional().describe('the table the values are for')
		}),
		output: z.strictObject({
			items: z.array(
				z.strictObject({
					name: z.string(),
					about: z.string(),
					values: z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string())]))
				})
			),
			attribution: z.array(z.string())
		}),
		kind: 'read',
		destructive: false,
		idempotent: true,
		openWorld: true,
		run: async (
			ctx,
			input: {
				provider: ProviderId;
				query: string;
				near?: string;
				base?: string;
				table?: string;
			}
		) => {
			const { provider } = input;
			const table =
				input.table === undefined ? undefined : locate(ctx.ws, input.base, input.table).table;
			const language = tableLanguage(ctx.ws, table?.id);
			if (overLookupLimit(ctx.actor.user))
				throw new ToolError('too many lookups in the last minute; wait and call again');
			const asked = isConnector(provider) ? ctx.connectors?.approved(provider) : provider;
			if (asked === undefined) {
				throw new ToolError('that service is not connected: the person has not approved it');
			}
			if (typeof asked !== 'string' && asked.auth !== 'none' && asked.secret === null) {
				throw new ToolError('that service still has no key: the person adds it in Settings');
			}
			const outputs = outputsOf(ctx, provider);
			const { items, attribution } = await suggest(asked, input.query, {
				near: nearOf(input.near),
				language
			});
			const first = items.slice(0, LOOKED_UP);
			const held = await details(
				asked,
				first.map((found) => found.id),
				language
			);
			return {
				items: first.map((found) => ({
					name: held.get(found.id)?.title ?? found.title,
					about: found.subtitle,
					values: typed(outputs, held.get(found.id)?.values ?? {})
				})),
				attribution
			};
		}
	},
	{
		name: 'undo',
		title: TITLES.undo,
		description:
			'Takes back the last write made with this connection: rows added, changed or deleted, a table, field or view. Call it again for the one before: a request that took several writes needs one call each, and earlier lists the writes made shortly before. What was changed since, in the app or elsewhere, stays and is listed in kept.',
		input: z.strictObject({}),
		output: UNDONE,
		kind: 'write',
		destructive: true,
		idempotent: false,
		run: (ctx) => {
			if (ctx.history === undefined) {
				throw new ToolError('undo is not available here');
			}
			const last = ctx.history.last();
			if (last === undefined) {
				throw new ToolError('nothing to undo: no change made with this connection still stands');
			}
			const { changes, kept } = revert(ctx.ws, last);
			ctx.commit({ summary: last.summary, changes, undoes: last.id });
			return {
				undone: last.summary,
				...(last.earlier?.length ? { earlier: last.earlier } : {}),
				...(kept.length === 0 ? {} : { kept })
			};
		}
	},
	{
		name: 'add_photo',
		title: TITLES.add_photo,
		description:
			'For a photo file you hold (a link needs no upload: write the URL into the image field). Gives an address that takes the file once, for 5 minutes: send its bytes as the body of a PUT, e.g. curl -X PUT -H "content-type: image/jpeg" --data-binary @photo.jpg "<upload_url>". The answer holds the photo\'s id: write it into an image field with add_rows or update_rows. It is stored upright, at most 2048 px on its long side, without its metadata.',
		input: z.strictObject({
			base: BASE,
			type: z.enum(IMAGE_TYPES).describe('the media type of the file'),
			size: z
				.number()
				.int()
				.positive()
				.max(MAX_IMAGE_BYTES)
				.describe('the exact size of the file in bytes')
		}),
		output: z.strictObject({ upload_url: z.string(), expires_in_seconds: z.number() }),
		kind: 'write',
		destructive: false,
		idempotent: false,
		run: (ctx, input: { base?: string; type: ImageType; size: number }) => {
			const base = findBase(ctx.ws, input.base);
			if (base.role === 'viewer') throw readOnly();
			if (ctx.upload === undefined) {
				throw new ToolError('photos cannot be uploaded from here');
			}
			const { url, seconds } = ctx.upload(base.id, input.type, input.size);
			return { upload_url: url, expires_in_seconds: seconds };
		}
	},
	{
		name: 'get_photo',
		title: TITLES.get_photo,
		description:
			'Shows you the photo in an image field of a row, as an image: to read a menu, a receipt or a plate. A cell can hold several; count says how many.',
		input: z.strictObject({
			base: BASE,
			table: TABLE,
			row: z.string().describe('the row\'s title or "_id"'),
			field: z.string().describe('name or id of the image field'),
			index: z.number().int().min(1).optional().describe('which one, from 1; 1 by default')
		}),
		output: z.strictObject({
			index: z.number(),
			count: z.number(),
			id: z.string(),
			w: z.number(),
			h: z.number(),
			name: z.string().optional()
		}),
		kind: 'read',
		destructive: false,
		idempotent: true,
		run: async (
			ctx,
			input: { base?: string; table: string; row: string; field: string; index?: number }
		) => {
			const { table } = locate(ctx.ws, input.base, input.table);
			const field = findField(ctx.ws, table.id, input.field);
			if (field.type !== 'image') {
				throw new ToolError(`${field.name} is not an image field`);
			}
			const row = ctx.ws.get(findTitled(ctx.ws, table.id, input.row));
			const images = imagesOf(row?.data[field.id]);
			const index = input.index ?? 1;
			const image = images[index - 1];
			if (image === undefined) {
				throw new ToolError(
					images.length === 0
						? `${field.name} is empty on that row`
						: `${field.name} holds ${images.length} on that row, not ${index}`
				);
			}
			const found = imageHostOf(ctx).read(table.base, image.id);
			if (found === null) {
				throw new ToolError(
					'this photo has not reached the server yet; it syncs from the device that added it'
				);
			}
			if (ctx.attach === undefined) {
				throw new ToolError('photos cannot be shown from here');
			}
			let shown = found;
			if (found.type === 'image/avif' || found.data.length > MAX_SHOWN_BYTES) {
				try {
					shown = await shownImage(found.data, MAX_SHOWN_BYTES);
				} catch (error) {
					if (!(error instanceof Unreadable)) throw error;
					throw new ToolError(
						`this photo cannot be read here (${found.type}); the person sees it in the app`
					);
				}
			}
			ctx.attach(shown);
			return {
				index,
				count: images.length,
				id: image.id,
				w: image.w,
				h: image.h,
				...(image.name === undefined ? {} : { name: image.name })
			};
		}
	},
	...sourceTools(refuse, (what) => {
		throw unchanged(what);
	}),
	...connectorTools(refuse),
	...pageTools(refuse)
];

export const TOOLS: Tool[] = ALL.map((tool) =>
	tool.kind === 'write' ? { ...tool, output: tool.output.extend(WRITTEN) } : tool
);

/** What only the app has, beside web search: a screen to show or ask on, a file to take in, a page to read for them. */
export const APP_ONLY = new Set([
	'ask',
	'open',
	'export',
	'export_table',
	'import_file',
	'read_page'
]);

// A photo sent to the chat already has its id.
export const MCP_ONLY = new Set(['add_photo']);

export function toolNamed(name: string): Tool | undefined {
	return TOOLS.find((tool) => tool.name === name);
}

function pathText(path: readonly PropertyKey[]): string {
	return path
		.map((part, index) =>
			typeof part === 'number' ? `[${part}]` : `${index === 0 ? '' : '.'}${String(part)}`
		)
		.join('');
}

function keysAt(schema: z.ZodType, path: readonly PropertyKey[]): string[] {
	let at: z.ZodType = schema;
	for (const part of [...path, null]) {
		while (at instanceof z.ZodOptional || at instanceof z.ZodNullable) {
			at = at.unwrap() as z.ZodType;
		}
		if (part === null) break;
		if (at instanceof z.ZodObject && typeof part === 'string' && part in at.shape) {
			at = at.shape[part] as z.ZodType;
		} else if (at instanceof z.ZodArray && typeof part === 'number') {
			at = at.element as z.ZodType;
		} else {
			return [];
		}
	}
	return at instanceof z.ZodObject ? Object.keys(at.shape) : [];
}

export function inputProblem(schema: z.ZodType, error: z.ZodError): string {
	return error.issues
		.slice(0, 5)
		.map((issue) => {
			const at = pathText(issue.path) || 'input';
			if (issue.code === 'unrecognized_keys') {
				const known = keysAt(schema, issue.path);
				const keys = issue.keys.map((key) => JSON.stringify(key)).join(', ');
				return `${at} takes no ${keys}${known.length > 0 ? `; it takes ${known.join(', ')}` : ''}`;
			}
			return `${at}: ${issue.message}`;
		})
		.join('; ');
}

/** The keys a change gives a new value: all of them for a record it creates. */
function changedKeys(ws: Workspace, change: Change): string[] {
	const rec = ws.get(change.id);
	return Object.keys(change.set).filter(
		(key) => rec === undefined || !sameValue(rec.data[key], change.set[key])
	);
}

const readOnly = (): ToolError =>
	new ToolError('this table is shared with the person to read only: nothing was written');

/** Refuses, before anything is written, changes the actor may not make, saying where to go instead. */
function refuseLocked(ws: Workspace, actor: Actor, changes: Change[]): void {
	const get = (id: string): Rec | undefined => ws.get(id);
	for (const change of changes) {
		const keys = lockedKeys(get, actor, change, changedKeys(ws, change));
		if (keys.length === 0) continue;
		const stored = ws.get(change.id);
		const shared = ws.base(stored?.base ?? change.base)?.role ?? null;
		if (shared === 'viewer') {
			throw readOnly();
		}
		if (shared !== null && change.kind !== 'row') {
			throw new ToolError(
				'this table is shared with the person: they may add, change and delete its rows, and only its owner changes the table, its fields or its views'
			);
		}
		const tableId = stored?.parent ?? change.parent;
		const table = JSON.stringify(ws.table(tableId)?.name ?? tableId);
		if (
			change.kind === 'row' &&
			(stored === undefined || keys.includes(DELETED) || keys.includes(CREATED))
		) {
			throw new ToolError(
				`${table} gets its rows from its source: none can be added or deleted here`
			);
		}
		if (change.kind === 'row') {
			const locked = ws
				.fields(tableId)
				.filter((field) => hasPath(get(field.id)))
				.map((field) => JSON.stringify(field.name));
			throw new ToolError(
				`${table} gets ${locked.join(', ')} from its source: change them there, or add your own field beside them`
			);
		}
		if (keys.includes('type')) {
			const field = JSON.stringify(ws.field(change.id)?.name ?? change.id);
			throw new ToolError(`${field} in ${table} gets its type from its source`);
		}
		throw new ToolError(`only a source sets ${keys.join(', ')}`);
	}
}

async function echo(ctx: ToolContext, changes: Change[]): Promise<ToolResult> {
	if (ctx.link === undefined || changes.length === 0) return {};
	try {
		return await written(ctx.ws, changes, ctx.link, `echo:${ctx.actor.user}`);
	} catch (error) {
		// The write stands: answering a failure would have it written twice.
		console.error('write echo failed:', error);
		return {};
	}
}

export async function runTool(
	ctx: ToolContext,
	tool: Tool,
	raw: unknown
): Promise<{ ok: true; result: ToolResult } | { ok: false; error: string; failed?: true }> {
	const parsed = tool.input.safeParse(raw ?? {});
	if (!parsed.success) {
		return { ok: false, error: inputProblem(tool.input, parsed.error) };
	}

	const changes: Change[] = [];
	ctx.made ??= new Set();
	const guarded: ToolContext = {
		...ctx,
		commit(action) {
			if (action.applied !== true) refuseLocked(ctx.ws, ctx.actor, action.changes);
			ctx.commit(action);
			changes.push(...action.changes);
		}
	};

	try {
		const result = await tool.run(guarded, parsed.data as never);
		return { ok: true, result: { ...result, ...(await echo(ctx, changes)) } };
	} catch (error) {
		if (error instanceof ToolError) {
			return { ok: false, error: error.message };
		}
		console.error(`${tool.name} failed:`, error);
		return {
			ok: false,
			error: `${tool.name} failed on the server; nothing was written`,
			failed: true
		};
	}
}
