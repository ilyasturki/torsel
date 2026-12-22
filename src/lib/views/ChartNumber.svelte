<script lang="ts">
	import { common } from '#lib/i18n/common.ts';
	import { views as words } from '#lib/i18n/views.ts';
	import Input from '#lib/ui/Input.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { selectAll } from '#lib/ui/select-all.ts';
	import { input, token } from '#lib/ui/styles.ts';

	let {
		label,
		text,
		value,
		placeholder,
		read,
		onset
	}: {
		/** The setting's name, for a screen reader and the dialog's title. */
		label: string;
		text: string;
		/** As the input shows it, empty when unset. */
		value: string;
		placeholder: string;
		/** Null for text that isn't an accepted number. */
		read: (raw: string) => number | null;
		/** Null clears the setting. */
		onset: (value: number | null) => void;
	} = $props();

	let open = $state(false);
	let draft = $state('');
	let invalid = $state(false);

	function start(): void {
		draft = value;
		invalid = false;
		open = true;
	}

	function save(): void {
		const number = draft.trim() === '' ? null : read(draft);
		if (draft.trim() !== '' && number === null) {
			invalid = true;
			return;
		}
		onset(number);
		open = false;
	}
</script>

<button type="button" class={token} aria-label="{label}: {text}" onclick={start}>
	<span class="max-w-48 truncate pr-1">{text}</span>
</button>
<Dialog bind:open title={label} onsubmit={save}>
	<Input
		inputmode="decimal"
		enterkeyhint="done"
		aria-label={label}
		aria-invalid={invalid}
		{placeholder}
		bind:value={draft}
		oninput={() => (invalid = false)}
		{@attach selectAll}
	/>
	{#if invalid}
		<p class="mt-1 text-sm text-ink" role="alert">{words.notANumber}</p>
	{/if}

	{#snippet footer()}
		{#if value !== ''}
			<Button
				variant="ghost"
				onclick={() => {
					onset(null);
					open = false;
				}}
			>
				{common.remove}
			</Button>
		{/if}
		<span class="flex-1"></span>
		<Button variant="primary" onclick={save}>{common.save}</Button>
	{/snippet}
</Dialog>
