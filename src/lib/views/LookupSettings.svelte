<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { connectors } from '#lib/client/connectors.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { addField, updateRecord } from '#lib/core/actions.ts';
	import {
		LOOKUP_OUTPUTS,
		LOOKUP_PROVIDERS,
		NO_LOOKUP,
		fits,
		guessTargets,
		isConnector,
		isLookupProvider,
		outputType
	} from '#lib/core/lookup.ts';
	import type { LookupSpec } from '#lib/core/lookup.ts';
	import type { Change, FieldDef, FieldType, Value } from '#lib/core/model.ts';
	import { numberedName } from '#lib/core/names.ts';
	import { addressTargets, nearby } from '#lib/core/implied.ts';
	import { connections as connectionWords } from '#lib/i18n/connections.ts';
	import { fields as fieldWords } from '#lib/i18n/fields.ts';
	import { lookup as words } from '#lib/i18n/lookup.ts';
	import Field from '#lib/ui/Field.svelte';
	import Select from '#lib/ui/Select.svelte';

	import Suggest from './Suggest.svelte';

	let { field }: { field: FieldDef } = $props();

	const NEW = 'new';

	const spec = $derived(field.lookup);
	const others = $derived.by(() => {
		void app.version;
		const locked = app.lockedFields(field.table);
		return app.ws
			.fields(field.table)
			.filter((other) => other.id !== field.id && !locked.has(other.id));
	});
	$effect(() => void connectors.load());

	// A connected service answers its owner alone, so only they may set a field to it.
	const services = $derived(
		app.guest(field.table) === null
			? (connectors.list ?? []).filter((one) => one.approved || one.id === spec?.provider)
			: []
	);

	const gone = $derived(
		app.guest(field.table) === null &&
			spec !== null &&
			isConnector(spec.provider) &&
			connectors.removed(spec.provider)
			? spec.provider
			: null
	);

	type Output = { key: string; label: string; type: FieldType };

	const outputs = $derived.by((): Output[] => {
		const provider = spec?.provider;
		if (provider === undefined) return [];
		if (isConnector(provider)) {
			return (connectors.find(provider)?.values ?? []).map(({ name, type }) => ({
				key: name,
				label: name,
				type
			}));
		}
		return Object.keys(LOOKUP_OUTPUTS[provider]).map((key) => ({
			key,
			label: words.outputs[key as keyof typeof words.outputs],
			type: outputType(provider, key) as FieldType
		}));
	});

	// What is being typed for "near"; null shows what is stored.
	let typed = $state<string | null>(null);

	function apply(next: LookupSpec | null, changes: Change[] = []): void {
		applyWithUndo(
			[
				...changes,
				...updateRecord(app.ws, field.id, { lookup: (next ?? NO_LOOKUP) as unknown as Value })
			],
			fieldWords.changed(field.name)
		);
	}

	/** Each value of a service goes to the field of the same name that can hold it. */
	function namesakes(id: string): Record<string, string> {
		return Object.fromEntries(
			(connectors.find(id)?.values ?? []).flatMap(({ name, type }) => {
				const found = others.find(
					(other) => other.name.toLowerCase() === name.toLowerCase() && fits(type, other.type)
				);
				return found === undefined ? [] : [[name, found.id]];
			})
		);
	}

	function choose(provider: string): void {
		if (isConnector(provider)) {
			apply({ provider, near: null, map: namesakes(provider) });
			return;
		}
		if (!isLookupProvider(provider)) {
			apply(null);
			return;
		}
		const around = provider === 'address' ? nearby(app.ws, field.table) : { near: null };
		const map =
			provider === 'address'
				? addressTargets(app.ws, app.ws.get(field.id)!, app.lockedFields(field.table))
				: guessTargets(provider, others, field.id);
		apply({ provider, ...around, map });
	}

	function aim(output: Output, target: string): void {
		if (spec === null) return;
		const map = { ...spec.map };
		let changes: Change[] = [];
		if (target === NEW) {
			const name = numberedName(
				app.ws.fields(field.table).map((other) => other.name),
				output.label
			);
			const made = addField(app.ws, field.table, { name, type: output.type });
			changes = made.changes;
			map[output.key] = made.id;
		} else if (target === '') {
			delete map[output.key];
		} else {
			map[output.key] = target;
		}
		apply({ ...spec, map }, changes);
	}

	function around(near: string | null, nearName?: string): void {
		typed = null;
		if (spec === null || spec.near === near) return;
		const { provider, map } = spec;
		apply({ provider, map, near, ...(nearName === undefined ? {} : { nearName }) });
	}
</script>

<div class="flex flex-col gap-2" data-testid="lookup-settings">
	<Field label={words.suggestions}>
		<Select
			options={[
				{ value: '', label: words.none },
				...LOOKUP_PROVIDERS.map((value) => ({ value, label: words.providers[value] })),
				...services.map((one) => ({ value: one.id, label: one.name })),
				...(gone === null ? [] : [{ value: gone, label: connectionWords.refused.gone }])
			]}
			value={spec?.provider ?? ''}
			onchange={choose}
		/>
	</Field>
	{#if spec !== null}
		<div class="grid grid-cols-2 gap-2">
			{#each outputs as output (output.key)}
				<Field label={output.label}>
					<Select
						options={[
							{ value: '', label: words.notFilled },
							...others
								.filter((other) => fits(output.type, other.type))
								.map((other) => ({ value: other.id, label: other.name })),
							{ value: NEW, label: words.newField, icon: 'plus' as const }
						]}
						value={spec.map[output.key] ?? ''}
						onchange={(target) => aim(output, target)}
					/>
				</Field>
			{/each}
		</div>
		{#if spec.provider === 'places' || spec.provider === 'address'}
			<div class="flex flex-col gap-1">
				<span class="text-sm font-medium text-ink-3">{words.near}</span>
				<Suggest
					{field}
					area
					label={words.near}
					sources={[]}
					text={typed ?? spec.nearName ?? spec.near ?? ''}
					oninput={(text) => (typed = text)}
					onpick={({ found }) => {
						if (found?.near !== undefined) around(found.near, found.title);
					}}
					onfocusout={() => {
						if (typed === '') around(null);
						typed = null;
					}}
				/>
			</div>
		{/if}
	{/if}
</div>
