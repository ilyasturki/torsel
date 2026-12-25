<script lang="ts">
	import { refusedOffline } from '#lib/client/events.ts';
	import { ApiError } from '#lib/client/api.ts';
	import { connectors, trySpec } from '#lib/client/connectors.svelte.ts';
	import { CONNECTOR_AUTH, MAX_VALUES, QUERY_SLOT, VALUE_TYPES } from '#lib/core/connector.ts';
	import type { Connector, ConnectorSpec, ConnectorValue, Sample } from '#lib/core/connector.ts';
	import { common } from '#lib/i18n/common.ts';
	import { connections as words } from '#lib/i18n/connections.ts';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Input from '#lib/ui/Input.svelte';
	import Select from '#lib/ui/Select.svelte';
	import { legend as legendClass } from '#lib/ui/styles.ts';

	import ConnectionResults from './ConnectionResults.svelte';

	let { connector, ondone }: { connector: Connector | null; ondone: () => void } = $props();

	// The form is mounted per connector: it starts from what that one holds and is its own after.
	/* svelte-ignore state_referenced_locally */
	const from = connector;
	// A short key has no hint to end in.
	const kept =
		from?.hint == null ? '' : from.hint === '' ? words.keyKeptShort : words.keyKept(from.hint);
	let name = $state(from?.name ?? '');
	let url = $state(from?.url ?? '');
	let items = $state(from?.items ?? '');
	let title = $state(from?.title ?? '');
	let subtitle = $state(from?.subtitle ?? '');
	let values = $state<ConnectorValue[]>(from?.values.map((value) => ({ ...value })) ?? []);
	let kind = $state<(typeof CONNECTOR_AUTH)[number]>(from?.auth.kind ?? 'none');
	let keyName = $state(from?.auth.name ?? '');
	let key = $state('');
	let word = $state(from?.example ?? '');
	let busy = $state(false);
	let problem = $state('');
	let results = $state<Sample[] | null>(null);

	const named = $derived(kind === 'header' || kind === 'query');

	const spec = (): ConnectorSpec => ({
		name: name.trim(),
		url: url.trim(),
		items: items.trim() || null,
		title: title.trim(),
		subtitle: subtitle.trim() || null,
		values: $state.snapshot(values).filter((value) => value.name !== '' && value.path !== ''),
		auth: { kind, name: named ? keyName.trim() : null }
	});

	const whole = $derived(name.trim() !== '' && url.trim() !== '' && title.trim() !== '');

	async function run(work: () => Promise<void>): Promise<void> {
		if (busy) return;
		busy = true;
		problem = '';
		try {
			await work();
		} catch (error) {
			refusedOffline('lookup', error);
			problem = error instanceof ApiError ? error.message : '';
		} finally {
			busy = false;
		}
	}

	function test(): void {
		void run(async () => {
			results = null;
			const read = await trySpec(spec(), word.trim(), {
				...(from === null ? {} : { id: from.id }),
				secret: key || null
			});
			results = read.results;
		});
	}

	function save(): void {
		void run(async () => {
			await connectors.save(from?.id ?? null, {
				spec: spec(),
				secret: key || null,
				example: word.trim() || null
			});
			ondone();
		});
	}
</script>

<form
	class="flex flex-col gap-3 rounded-box bg-tint p-3"
	data-testid="connection-form"
	onsubmit={(event) => {
		event.preventDefault();
		save();
	}}
>
	<Field label={words.name}><Input bind:value={name} maxlength={60} required /></Field>
	<Field label={words.url}>
		<Input
			bind:value={url}
			type="url"
			inputmode="url"
			autocapitalize="off"
			spellcheck="false"
			placeholder="https://…?q={QUERY_SLOT}"
			required
		/>
	</Field>
	<div class="grid gap-3 sm:grid-cols-3">
		<Field label={words.items}>
			<Input bind:value={items} autocapitalize="off" placeholder={words.itemsAuto} />
		</Field>
		<Field label={words.result}><Input bind:value={title} autocapitalize="off" required /></Field>
		<Field label={words.second}><Input bind:value={subtitle} autocapitalize="off" /></Field>
	</div>

	<fieldset class="flex flex-col gap-2">
		<legend class="mb-1 text-sm font-medium text-ink-3">{words.values}</legend>
		{#each values as value, index (index)}
			<div class="flex flex-wrap items-center gap-2">
				<Input
					class="min-w-32 flex-1"
					bind:value={value.name}
					aria-label={words.value}
					placeholder={words.value}
				/>
				<Input
					class="min-w-32 flex-1"
					bind:value={value.path}
					autocapitalize="off"
					aria-label={words.path}
					placeholder={words.path}
				/>
				<Select
					class="w-32"
					options={VALUE_TYPES.map((type) => ({ value: type, label: words.types[type] }))}
					bind:value={value.type}
					aria-label={words.types.text}
				/>
				<IconButton icon="x" label={words.removeValue} onclick={() => values.splice(index, 1)} />
			</div>
		{/each}
		{#if values.length < MAX_VALUES}
			<Button
				class="self-start"
				variant="ghost"
				onclick={() => values.push({ name: '', path: '', type: 'text' })}
			>
				{words.addValue}
			</Button>
		{/if}
	</fieldset>

	<div class="grid gap-3 sm:grid-cols-3">
		<Field label={words.keyKind}>
			<Select
				options={CONNECTOR_AUTH.map((value) => ({ value, label: words.kinds[value] }))}
				bind:value={kind}
			/>
		</Field>
		{#if named}
			<Field label={words.keyName}>
				<Input bind:value={keyName} autocapitalize="off" spellcheck="false" />
			</Field>
		{/if}
		{#if kind !== 'none'}
			<Field label={words.key}>
				<Input
					bind:value={key}
					type="password"
					autocomplete="off"
					data-1p-ignore
					placeholder={kept}
				/>
			</Field>
		{/if}
	</div>

	<div class="flex gap-2">
		<Input
			class="min-w-0 flex-1"
			bind:value={word}
			aria-label={words.word}
			placeholder={words.word}
		/>
		<Button onclick={test} disabled={busy || !whole || word.trim() === ''}>{words.test}</Button>
	</div>
	{#if results !== null}
		{#if results.length === 0}
			<p class="text-sm text-ink-3" role="status">{words.nothing}</p>
		{:else}
			<ConnectionResults {results} />
		{/if}
	{/if}
	{#if problem}<p class="text-sm text-ink-3" role="alert">{problem}</p>{/if}

	<div class="flex justify-end gap-2">
		<Button variant="ghost" onclick={ondone}>{common.cancel}</Button>
		<Button type="submit" variant="primary" disabled={busy || !whole}>{words.save}</Button>
	</div>
</form>
