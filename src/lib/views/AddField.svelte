<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { applyWithUndo } from '#lib/client/toast.svelte.ts';
	import { addField } from '#lib/core/actions.ts';
	import { nameTaken } from '#lib/core/names.ts';
	import { common } from '#lib/i18n/common.ts';
	import { fields as words } from '#lib/i18n/fields.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Input from '#lib/ui/Input.svelte';

	/** A phone names its new column here; on a computer it is named in its header. */
	let {
		tableId,
		open = $bindable(false),
		at
	}: {
		tableId: string;
		open?: boolean;
		/** Where the new field goes among the table's fields; last when left out. */
		at?: number;
	} = $props();

	let name = $state('');
	const taken = $derived(nameTaken(app.ws.fields(tableId), name));

	function add(): void {
		const label = name.trim();
		if (label === '') {
			open = false;
			return;
		}
		if (taken !== undefined) return;
		const { changes } = addField(app.ws, tableId, { name: label, type: 'text', auto: true }, at);
		applyWithUndo(changes, words.added(label));
		name = '';
	}

	/** A phone's toast stands above this sheet, off the name being typed. */
	function underToast(node: HTMLElement): (() => void) | undefined {
		const sheet = node.closest<HTMLElement>('[data-dialog-content]');
		if (sheet === null) return undefined;
		const root = document.documentElement.style;
		const observer = new ResizeObserver(() =>
			root.setProperty('--toast', `${sheet.offsetHeight + 8}px`)
		);
		observer.observe(sheet);
		return () => {
			observer.disconnect();
			root.removeProperty('--toast');
		};
	}
</script>

<Dialog bind:open title={words.addField} typeOnOpen>
	<div class="flex flex-col gap-2" {@attach underToast}>
		<Input
			bind:value={name}
			placeholder={words.fieldName}
			aria-label={words.fieldName}
			onkeydown={(event) => {
				if (event.key === 'Enter') {
					event.preventDefault();
					add();
				}
			}}
		/>
		{#if taken}
			<p class="px-1 text-sm text-ink-3" role="alert">{words.nameTaken(taken.name)}</p>
		{/if}
		<Button variant="primary" disabled={name.trim() === '' || taken !== undefined} onclick={add}>
			{common.add}
		</Button>
	</div>
</Dialog>
