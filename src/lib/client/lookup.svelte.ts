import { updateRow } from '../core/actions.ts';
import { suggest } from '../core/form.ts';
import { missesKey } from '../core/connector.ts';
import type { Connector } from '../core/connector.ts';
import { isConnector, tableLanguage } from '../core/lookup.ts';
import type { Found, Item } from '../core/lookup.ts';
import type { FieldDef, Value } from '../core/model.ts';
import { createdAt } from '../core/workspace.ts';
import { connections as connectionWords } from '../i18n/connections.ts';
import { lookup as words } from '../i18n/lookup.ts';
import { views as viewWords } from '../i18n/views.ts';
import type { Source } from '../views/Suggest.svelte';
import { request } from './api.ts';
import { app } from './app.svelte.ts';
import type { Group } from './app.svelte.ts';
import { connectors } from './connectors.svelte.ts';
import { keying } from './keying.svelte.ts';
import { choiceChanges, pickedValues } from './picked.ts';
import type { Picked } from './picked.ts';
import { reconnect } from './reconnect.svelte.ts';

const WAIT_MS = 300;
const SHORTEST = 3;

function query(field: FieldDef, provider: string, params: Record<string, string>): string {
	const language = tableLanguage(app.ws, field.table);
	return new URLSearchParams({
		provider,
		...params,
		...(language === null ? {} : { language })
	}).toString();
}

/** Said in place of the suggestions of a connection that was removed. */
function goneSource(field: FieldDef): Source {
	return {
		name: connectionWords.refused.gone,
		options: [
			{
				key: 'reconnect',
				label: connectionWords.chooseAgain,
				act: () => (reconnect.field = field.id)
			}
		]
	};
}

/** Said in place of the suggestions of a service still without its key. */
function keySource({ id, name }: Connector): Source {
	return {
		name,
		options: [
			{
				key: 'key',
				label: connectionWords.keyMissing,
				detail: connectionWords.addKey,
				act: () => (keying.service = id)
			}
		]
	};
}

/** The outside suggestions of one box; none offline or while there is no answer. */
export class Outside {
	public source = $state.raw<Source | null>(null);
	public credit = $state.raw('');
	private timer: ReturnType<typeof setTimeout> | undefined;
	private asked = 0;

	/** `area` searches where a field's suggestions can be near, not what fills it. */
	public ask(field: FieldDef, text: string, area = false): void {
		const spec = field.lookup;
		const q = text.trim();
		const asked = (this.asked += 1);
		clearTimeout(this.timer);
		const service = spec !== null && !area && isConnector(spec.provider) ? spec.provider : null;
		// A connected service answers its owner alone.
		const refused = service !== null && app.guest(field.table) !== null;
		if (spec === null || refused || q.length < SHORTEST || !navigator.onLine) {
			this.source = null;
			return;
		}
		this.timer = setTimeout(async () => {
			const listed = (): Connector | undefined =>
				service === null ? undefined : connectors.find(service);
			const keyless = (): Connector | undefined => {
				const one = listed();
				return one !== undefined && one.approved && missesKey(one) ? one : undefined;
			};
			// Read again where the list says no key: it may have been added from another device.
			if (service !== null && (listed() === undefined || keyless() !== undefined)) {
				await connectors.load();
			}
			const near: Record<string, string> = area
				? { scope: 'area' }
				: spec.near === null
					? {}
					: { near: spec.near };
			const gone = (): boolean => service !== null && connectors.removed(service);
			const answer =
				gone() || keyless() !== undefined
					? null
				: await request<{ items: Found[]; attribution: string[]; name?: string }>(
						`/api/lookup?${query(field, area ? 'places' : spec.provider, { q, ...near })}`
					).catch(() => null);
			// Refused may mean it was removed from another device since the list was read.
			if (answer === null && service !== null) await connectors.load();
			if (asked !== this.asked) return;
			if (gone()) {
				this.credit = '';
				this.source = goneSource(field);
				return;
			}
			const unkeyed = keyless();
			if (unkeyed !== undefined) {
				this.credit = '';
				this.source = keySource(unkeyed);
				return;
			}
			this.credit = answer?.attribution.join(', ') ?? '';
			this.source =
				answer === null || answer.items.length === 0
					? null
					: {
							name: isConnector(spec.provider)
								? (answer.name ?? '')
								: words.providers[spec.provider],
							options: answer.items.map((found) => ({
								key: found.id,
								label: found.title,
								detail: found.subtitle,
								found
							}))
						};
		}, WAIT_MS);
	}

	public clear(): void {
		this.asked += 1;
		clearTimeout(this.timer);
		this.source = null;
	}
}

/** The names already in the column, newest first. */
export function pastNames(field: FieldDef, text: string): Source[] {
	const newest = app.ws.rows(field.table).toSorted((a, b) => createdAt(b) - createdAt(a));
	const found = suggest(newest, field, text);
	if (found.length === 0) return [];
	return [
		{
			name: viewWords.alreadyLogged,
			options: found.map(({ value }) => ({ key: value, label: value }))
		}
	];
}

export async function fetchPicked(field: FieldDef, found: Found): Promise<Item | null> {
	const answer = await request<{ item: Item | null }>(
		`/api/lookup/item?${query(field, field.lookup?.provider ?? '', { id: found.id })}`
	).catch(() => null);
	return answer?.item ?? null;
}

/**
 * Once the picked thing's values arrive, adds them to the step that wrote its name, so one undo
 * takes back all of it. A cell retyped or changed meanwhile is left as it is. Returns what the pick
 * holds, its offers included, once written.
 */
export async function fillRow(
	group: Group | null,
	label: string,
	rowId: string,
	field: FieldDef,
	found: Found,
	was: Value = null
): Promise<Picked | null> {
	const before = { ...app.ws.live(rowId)?.data };
	const item = await fetchPicked(field, found);
	const row = app.ws.live(rowId);
	if (item === null || row === undefined || row.data[field.id] !== found.title) return null;
	const picked = pickedValues(app.ws, field, item, { ...row.data, [field.id]: was });
	const values = Object.fromEntries(
		Object.entries(picked.values).filter(
			([id]) => JSON.stringify(row.data[id]) === JSON.stringify(before[id])
		)
	);
	const changes = [...choiceChanges(app.ws, values), ...updateRow(app.ws, rowId, values)];
	// The name was already there, so picking it made no step to add to.
	if (group === null) return app.apply(changes, label) === null ? null : picked;
	return app.amend(group.id, changes) ? picked : null;
}
