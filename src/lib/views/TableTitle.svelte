<script lang="ts">
	import { tick, untrack } from 'svelte';

	import { app } from '#lib/client/app.svelte.ts';
	import { pastedCells, shell } from '#lib/client/shell.svelte.ts';
	import { applyWithUndo, showToast } from '#lib/client/toast.svelte.ts';
	import { updateRecord } from '#lib/core/actions.ts';
	import { nameTaken } from '#lib/core/names.ts';
	import type { TableDef } from '#lib/core/model.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import { table as words } from '#lib/i18n/table.ts';
	import Input from '#lib/ui/Input.svelte';
	import { fieldFill, fieldFocus } from '#lib/ui/styles.ts';

	import SourceGlyph from './SourceGlyph.svelte';
	import TableSwitcher from './TableSwitcher.svelte';

	let {
		table,
		rows,
		title
	}: {
		table: TableDef;
		rows: number;
		/** What the screen shows, where that is not the table's own rows. */
		title: string;
	} = $props();

	let editing = $state(false);
	/** Naming a new table: it is one step with its making, and Enter goes on to its first field. */
	let naming = $state<{ step: number | undefined } | null>(null);
	let heading: HTMLElement | undefined = $state();
	let draft = $state('');

	$effect(() => {
		if (shell.renamingTable === table.id) {
			shell.renamingTable = null;
			untrack(begin);
		} else if (shell.namingTable?.table === table.id) {
			const { step } = shell.namingTable;
			shell.namingTable = null;
			untrack(() => begin({ step }));
		}
	});

	// The views sit beside the name: the field keeps the name's width, plus the 12px its -mx-1.5 takes back, so nothing moves when it closes.
	let width = $state(0);

	function begin(fresh: typeof naming = null): void {
		naming = fresh;
		width = heading?.offsetWidth ?? 0;
		draft = fresh ? '' : table.name;
		editing = true;
	}

	function commit(): void {
		if (!editing) return;
		editing = false;
		const name = draft.trim();
		const holder = nameTaken(app.ws.tables(table.space), name, table.id);
		if (holder !== undefined) {
			showToast(words.nameTaken(holder.name));
			return;
		}
		const given = name !== '' && name !== table.name;
		const changes = given ? updateRecord(app.ws, table.id, { name }) : [];
		const step = naming?.step;
		if (step !== undefined && (!given || app.amend(step, changes))) {
			showToast(shellWords.tableCreated(given ? name : table.name), step);
		} else if (given) {
			applyWithUndo(changes, words.tableRenamed);
		}
	}

	/** A rename ended from the keyboard hands focus back to the name, not to the page. */
	async function refocus(): Promise<void> {
		await tick();
		heading?.querySelector<HTMLElement>('button')?.focus();
	}

	function select(node: HTMLInputElement): void {
		// `bind:value` fills the input after this runs, and an empty input selects nothing.
		node.value = untrack(() => draft);
		node.focus();
		node.select();
	}
</script>

<h1 bind:this={heading} class="flex min-w-0" aria-label={title}>
	{#if editing}
		<Input
			bare
			{@attach select}
			class="-mx-1.5 field-sizing-content h-control max-w-full rounded-box px-1.5 text-title font-semibold {fieldFill} {fieldFocus}"
			style="min-width: {naming ? '16ch' : `${width + 12}px`}"
			aria-label={words.tableName}
			placeholder={words.tableName}
			bind:value={draft}
			onblur={commit}
			onpaste={(event) => {
				const text = rows === 0 ? pastedCells(event) : null;
				if (text !== null) {
					event.preventDefault();
					editing = false;
					shell.importing = { text, into: table.id };
				}
			}}
			onkeydown={(event) => {
				if (event.key === 'Enter') {
					event.preventDefault();
					commit();
					if (naming) shell.addingField = true;
					else void refocus();
				} else if (event.key === 'Escape') {
					if (naming) {
						draft = '';
						commit();
					} else {
						editing = false;
					}
					void refocus();
				}
			}}
		/>
	{:else}
		<TableSwitcher name={title} current={table.id} />
	{/if}
</h1>
{#if !editing}
	<SourceGlyph table={table.id} />
{/if}
