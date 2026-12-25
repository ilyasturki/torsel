// Each launch of the app as Umami got it, then its taps per row and its refusals.
// Reads a JSON array, from a file, an address or `-`: Umami's rows `{name, data}`, or the fake's hits `{body}`.
import { readFileSync } from 'node:fs';

type Data = Record<string, string | number>;
type Row = { name: string; data: Data };

const PAUSE_S = 20;
const ENVELOPE = new Set(['accountId', 'session', 'seq', 'at', 'client', 'version', 'screen']);
const SLIPS = /^(?:row_corrected|form_left|picker_closed|action_refused|assistant_refused)$/u;

function rowOf(item: { body?: string; name?: string; data?: Data }): Row | null {
	if (item.body !== undefined) {
		return rowOf((JSON.parse(item.body) as { payload: { name: string; data: Data } }).payload);
	}
	return item.data?.session === undefined ? null : { name: item.name ?? '', data: item.data };
}

const median = (values: number[]): number =>
	values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) / 2)];

const clock = (at: number): string => new Date(at).toLocaleTimeString('en-GB');

export function timeline(items: Parameters<typeof rowOf>[0][]): string {
	const launches = Map.groupBy(
		items.map(rowOf).filter((row) => row !== null),
		(row) => String(row.data.session)
	);
	const out: string[] = [];
	const sorted = [...launches].sort(([, a], [, b]) => Number(a[0].data.at) - Number(b[0].data.at));
	for (const [session, rows] of sorted) {
		rows.sort((a, b) => Number(a.data.seq) - Number(b.data.seq));
		const { client, version, at } = rows[0].data;
		out.push(
			`# ${new Date(Number(at)).toLocaleDateString('en-CA')} ${session} ${client} ${version}`
		);
		let last = Number(at);
		for (const { name, data } of rows) {
			const gap = Math.round((Number(data.at) - last) / 1000);
			last = Number(data.at);
			const said = Object.entries(data)
				.filter(([key]) => !ENVELOPE.has(key))
				.map(
					([key, value]) =>
						`${key}=${typeof value === 'string' ? value.replace(/\.0000$/u, '') : value}`
				);
			// The rest before a row is no hesitation: a row is slow by its own entry.
			const slow = name === 'row_added' ? Number(data.seconds) : gap;
			const mark = SLIPS.test(name) || slow >= PAUSE_S ? '!' : ' ';
			out.push(
				`${mark} ${clock(last)} +${String(gap).padStart(3)}s  ${String(data.screen).padEnd(8)} ${name} ${said.join(' ')}`.trimEnd()
			);
		}
		const added = rows.filter((row) => row.name === 'row_added');
		if (added.length > 0) {
			const taps = added.map((row) => Number(row.data.taps));
			const seconds = added.map((row) => Number(row.data.seconds));
			const pauses = added.map((row) => Number(row.data.pause));
			const line = (name: string, values: number[]): string =>
				`${name} ${values.join(' ')} (median ${median(values)})`;
			out.push(
				`rows ${added.length}: ${line('taps', taps)}, ${line('entry seconds', seconds)}, ${line('pause before', pauses)}`
			);
		}
		const refusals = rows.filter((row) => row.name.endsWith('_refused'));
		if (refusals.length > 0) {
			const counted = Map.groupBy(refusals, (row) =>
				[row.data.action ?? 'assistant', row.data.reason].join(' ')
			);
			out.push(
				`refusals: ${[...counted].map(([key, list]) => `${key} ×${list.length}`).join(', ')}`
			);
		}
		out.push('');
	}
	return out.join('\n');
}

if (import.meta.main) {
	const from = process.argv[2] ?? '-';
	const text = /^https?:/u.test(from)
		? await (await fetch(from)).text()
		: readFileSync(from === '-' ? 0 : from, 'utf8');
	process.stdout.write(timeline(JSON.parse(text) as Parameters<typeof rowOf>[0][]));
}
