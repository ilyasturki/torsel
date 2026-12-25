<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { moveToNewSpace, moveToSpace } from '#lib/client/space.svelte.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Row from '#lib/ui/Row.svelte';

	import NameSheet from './NameSheet.svelte';

	let { table, open = $bindable(false) }: { table: string | null; open?: boolean } = $props();

	let creating = $state(false);

	const moved = $derived.by(() => {
		void app.version;
		return table === null ? undefined : app.ws.table(table);
	});
	const spaces = $derived.by(() => {
		void app.version;
		return app.ws.bases();
	});
</script>

{#if moved !== undefined}
	<Dialog bind:open title={words.moveTitle(moved.name)} readFirst>
		<div class="-mx-4 flex flex-col">
			{#each spaces as space (space.id)}
				<Row
					chosen={space.id === moved.space}
					onclick={() => {
						open = false;
						moveToSpace(moved.id, space.id);
					}}
				>
					{space.name}
				</Row>
			{/each}
			<Row
				icon="plus"
				onclick={() => {
					open = false;
					creating = true;
				}}
			>
				{words.newSpace}
			</Row>
		</div>
	</Dialog>
	<NameSheet
		bind:open={creating}
		title={words.newSpace}
		placeholder={words.spacePlaceholder}
		onsave={(name) => moveToNewSpace(moved.id, name)}
	/>
{/if}
