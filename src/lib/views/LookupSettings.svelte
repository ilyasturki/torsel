<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { addField, updateRecord } from '#lib/core/actions.ts';
	import {
		LOOKUP_OUTPUTS,
		LOOKUP_PROVIDERS,
		NO_LOOKUP,
		guessTargets,
		isLookupProvider,
		outputFits,
		outputType
	} from '#lib/core/lookup.ts';
	import type { LookupSpec } from '#lib/core/lookup.ts';
	import type { Change, FieldDef, Value } from '#lib/core/model.ts';
	import { numberedName } from '#lib/core/names.ts';
	import { nearby } from '#lib/core/implied.ts';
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
	const outputs = $derived(
		spec === null
			? []
			: (Object.keys(LOOKUP_OUTPUTS[spec.provider]) as (keyof typeof words.outputs)[])
	);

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

	function choose(provider: string): void {
		if (!isLookupProvider(provider)) {
			apply(null);
			return;
		}
		const around = provider === 'address' ? nearby(app.ws, field.table) : { near: null };
		apply({ provider, ...around, map: guessTargets(provider, others, field.id) });
	}

	function aim(output: keyof typeof words.outputs, target: string): void {
		if (spec === null) return;
		const map = { ...spec.map };
		let changes: Change[] = [];
		if (target === NEW) {
			const type = outputType(spec.provider, output) ?? 'text';
			const name = numberedName(
				app.ws.fields(field.table).map((other) => other.name),
				words.outputs[output]
			);
			const made = addField(app.ws, field.table, { name, type });
			changes = made.changes;
			map[output] = made.id;
		} else if (target === '') {
			delete map[output];
		} else {
			map[output] = target;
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
				...LOOKUP_PROVIDERS.map((value) => ({ value, label: words.providers[value] }))
			]}
			value={spec?.provider ?? ''}
			onchange={choose}
		/>
	</Field>
	{#if spec !== null}
		<div class="grid grid-cols-2 gap-2">
			{#each outputs as output (output)}
				<Field label={words.outputs[output]}>
					<Select
						options={[
							{ value: '', label: words.notFilled },
							...others
								.filter((other) => outputFits(spec.provider, output, other.type))
								.map((other) => ({ value: other.id, label: other.name })),
							{ value: NEW, label: words.newField, icon: 'plus' as const }
						]}
						value={spec.map[output] ?? ''}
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
