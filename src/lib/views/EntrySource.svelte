<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { counterField, dayField } from '#lib/core/form.ts';
	import type { ChoiceSource, FieldDef, ViewConfig } from '#lib/core/model.ts';
	import { isNumeric } from '#lib/core/model.ts';
	import { defaultSource } from '#lib/core/options.ts';
	import { home as homeWords } from '#lib/i18n/home.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Field from '#lib/ui/Field.svelte';
	import { fieldIcon } from '#lib/ui/field-icons.ts';
	import Select, { type Option } from '#lib/ui/Select.svelte';

	let {
		tableId,
		config,
		edit
	}: {
		tableId: string;
		config: ViewConfig;
		edit: (change: (next: ViewConfig) => void) => void;
	} = $props();

	const PICKED = new Set(['choice', 'link', 'text']);

	const source = $derived(config.source);

	const fields = $derived.by(() => {
		void app.version;
		return app.ws.fields(tableId);
	});
	const theirs = $derived.by(() => {
		void app.version;
		return source === undefined ? [] : app.ws.fields(source.table);
	});
	const tables = $derived.by(() => {
		void app.version;
		const base = app.ws.table(tableId)?.base;
		return base === undefined ? [] : app.ws.tables(base).filter((table) => table.id !== tableId);
	});

	const options = (list: FieldDef[]): Option[] =>
		list.map((field) => ({ value: field.id, label: field.name, icon: fieldIcon(field.type) }));
	const orNothing = (list: FieldDef[]): Option[] => [
		{ value: '', label: words.nothing },
		...options(list)
	];

	const picked = $derived(fields.filter((field) => PICKED.has(field.type)));
	function counterBy(field: string): FieldDef | undefined {
		const own = app.ws.field(field);
		if (own === undefined) return undefined;
		const rows = app.ws.rows(tableId);
		const day = dayField(fields, rows, []);
		const others = fields.filter((other) => other.id !== field);
		return counterField(others, [own], rows, (row) =>
			String(row.data[day?.id ?? ''] ?? '').slice(0, 10)
		);
	}

	const started = $derived.by(() => {
		if (source === undefined) return [];
		const counter = counterBy(source.field)?.id;
		return fields.filter(
			(field) =>
				(isNumeric(field.type) || field.type === 'text') &&
				field.id !== source.field &&
				field.id !== source.where?.equals &&
				field.id !== counter
		);
	});

	/** The fields' names match the two tables up; what is chosen here afterwards is kept. */
	function connect(field: string, table: string): void {
		const own = app.ws.field(field);
		const next = own && defaultSource(app.ws, own, table, counterBy(field));
		if (next !== undefined) edit((view) => (view.source = next));
	}

	function pickField(field: string): void {
		if (field === '') {
			edit((next) => delete next.source);
			return;
		}
		const table = source?.table ?? tables.at(0)?.id;
		if (table !== undefined) connect(field, table);
	}

	function change(set: (next: ChoiceSource) => void): void {
		edit((view) => {
			if (view.source !== undefined) set(view.source);
		});
	}

	const startOf = (field: FieldDef): string =>
		source?.starts?.find((start) => start.field === field.id)?.from ?? '';

	function setStart(field: FieldDef, from: string): void {
		change((next) => {
			const kept = (next.starts ?? []).filter((start) => start.field !== field.id);
			next.starts = from === '' ? kept : [...kept, { field: field.id, from }];
		});
	}
</script>

{#if tables.length > 0 && picked.length > 0}
	<Field label={words.choicesFrom}>
		<Select options={orNothing(picked)} value={source?.field ?? ''} onchange={pickField} />
	</Field>
	{#if source !== undefined}
		<Field label={homeWords.table}>
			<Select
				options={tables.map((table) => ({ value: table.id, label: table.name }))}
				value={source.table}
				onchange={(table) => connect(source.field, table)}
			/>
		</Field>
		<Field label={words.sourceName}>
			<Select
				options={options(theirs)}
				value={source.name}
				onchange={(name) => change((next) => (next.name = name))}
			/>
		</Field>
		<Field label={words.sourceWhere}>
			<Select
				options={orNothing(theirs)}
				value={source.where?.field ?? ''}
				onchange={(field) =>
					change((next) => {
						const equals = next.where?.equals ?? picked.find((one) => one.id !== next.field)?.id;
						if (field === '' || equals === undefined) delete next.where;
						else next.where = { field, equals };
					})}
			/>
		</Field>
		{#if source.where !== undefined}
			<Field label={words.sourceEquals}>
				<Select
					options={options(picked.filter((field) => field.id !== source.field))}
					value={source.where.equals}
					onchange={(equals) =>
						change((next) => {
							if (next.where !== undefined) next.where.equals = equals;
						})}
				/>
			</Field>
		{/if}
		<Field label={words.sourceCount}>
			<Select
				options={orNothing(theirs.filter((field) => field.type === 'number'))}
				value={source.count ?? ''}
				onchange={(count) =>
					change((next) => {
						if (count === '') delete next.count;
						else next.count = count;
					})}
			/>
		</Field>
		{#each started as field (field.id)}
			<Field label={words.startsFrom(field.name)}>
				<Select
					options={orNothing(theirs)}
					value={startOf(field)}
					onchange={(from) => setStart(field, from)}
				/>
			</Field>
		{/each}
	{/if}
{/if}
