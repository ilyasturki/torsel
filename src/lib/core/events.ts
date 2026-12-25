// What the client may count. Every value is an enum or a small number: never a name, a value, a title or a row's id.

export const SCREENS = [
	'home',
	'settings',
	'form',
	'grid',
	'list',
	'chart',
	'table',
	'login',
	'authorize',
	'invitation',
	'other'
] as const;
export type Screen = (typeof SCREENS)[number];

export const ADD_SOURCES = ['form', 'sheet', 'grid'] as const;
export type AddSource = (typeof ADD_SOURCES)[number];

export const CORRECTIONS = ['edited', 'deleted', 'undone', 'restored'] as const;

export const PICKERS = ['select', 'cell', 'date'] as const;
export type Picker = (typeof PICKERS)[number];

export const REASONS = [
	'incomplete',
	'unreadable',
	'offline',
	'signed_out',
	'forbidden',
	'not_found',
	'conflict',
	'too_big',
	'rate_limited',
	'invalid',
	'server',
	'model'
] as const;
export type Reason = (typeof REASONS)[number];

export const ACTIONS = [
	'add',
	'edit',
	'start',
	'screen',
	'sync',
	'sign_in',
	'assistant',
	'share',
	'publish',
	'source',
	'lookup',
	'image',
	'other'
] as const;
export type Action = (typeof ACTIONS)[number];

export const ERROR_KINDS = [
	'Error',
	'TypeError',
	'RangeError',
	'ReferenceError',
	'SyntaxError',
	'DOMException'
] as const;
export type ErrorKind = (typeof ERROR_KINDS)[number];

export const CLIENTS = ['web', 'app'] as const;

const MAX_COUNT = 1_000_000;

// A file our build emits, under its hashed name: no text of anyone's fits, nor a path or an address.
const PLACE =
	/^(?:(?:app|start|payload|\d{1,3}|sqlite3-opfs-async-proxy)\.|sqlite3-worker1-)?[\w-]{8}\.js:\d{1,7}:\d{1,7}$/u;

/** `YYYY.M.D[.N]` as `scripts/release-version.sh` names a release, a build's git revision, or package.json's `0.0.0`. */
export const VERSION = /^(?:\d{1,4}\.\d{1,2}\.\d{1,2}(?:\.\d{1,3})?|[0-9a-f]{7,12}(?:-dirty)?)$/u;

type Check = readonly string[] | 'count' | 'place';

const EVENTS = {
	screen_opened: {},
	row_added: { from: ADD_SOURCES, taps: 'count', pause: 'count', seconds: 'count' },
	row_corrected: { from: ADD_SOURCES, how: CORRECTIONS },
	form_left: { from: ADD_SOURCES, taps: 'count', pause: 'count', seconds: 'count' },
	picker_closed: { picker: PICKERS },
	assistant_opened: {},
	assistant_answered: { seconds: 'count' },
	assistant_refused: { reason: REASONS },
	action_refused: { action: ACTIONS, reason: REASONS },
	script_error: { kind: ERROR_KINDS, place: 'place' },
	slow_action: { action: ACTIONS, ms: 'count' }
} as const satisfies Record<string, Record<string, Check>>;

export type EventName = keyof typeof EVENTS;

type Value<C> = C extends readonly (infer V)[] ? V : C extends 'count' ? number : string;

export type EventData<N extends EventName> = {
	-readonly [K in keyof (typeof EVENTS)[N]]: Value<(typeof EVENTS)[N][K]>;
};

export type ClientEvent = {
	name: EventName;
	/** Epoch milliseconds, on the device. */
	at: number;
	/** The order within a launch of the app. */
	seq: number;
	/** Random per launch. */
	session: string;
	screen: Screen;
	data: Record<string, string | number>;
};

export const MAX_BATCH = 50;

function passes(check: Check, value: unknown): value is string | number {
	if (check === 'count') {
		return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_COUNT;
	}
	if (typeof value !== 'string') return false;
	return check === 'place' ? PLACE.test(value) : check.includes(value);
}

/** The event as the list has it, anything extra left out; null when it is not on it. */
export function readEvent(sent: unknown): ClientEvent | null {
	if (typeof sent !== 'object' || sent === null) return null;
	const { name, at, seq, session, screen, data } = sent as Record<string, unknown>;
	if (typeof name !== 'string' || !Object.hasOwn(EVENTS, name)) return null;
	if (typeof at !== 'number' || !Number.isFinite(at)) return null;
	if (!passes('count', seq) || !passes(SCREENS, screen)) return null;
	if (typeof session !== 'string' || !/^[a-z0-9]{8}$/u.test(session)) return null;
	const checks: Record<string, Check> = EVENTS[name as EventName];
	const held = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
	const kept: Record<string, string | number> = {};
	for (const [key, check] of Object.entries(checks)) {
		const value = held[key];
		if (!passes(check, value)) return null;
		kept[key] = value;
	}
	return {
		name: name as EventName,
		at,
		seq: seq as number,
		session,
		screen: screen as Screen,
		data: kept
	};
}
