<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { formatNumber } from '#lib/client/format.ts';
	import { addSpace } from '#lib/client/space.svelte.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import Row from '#lib/ui/Row.svelte';

	import NameSheet from './NameSheet.svelte';
	import SpaceActions from './SpaceActions.svelte';

	let creating = $state(false);
	let picked = $state<string | null>(null);
	let open = $state(false);
	let anchor = $state<HTMLElement | null>(null);

	const spaces = $derived.by(() => {
		void app.version;
		return app.ws.bases().map((space) => ({ ...space, tables: app.ws.tables(space.id).length }));
	});
</script>

<div class="flex flex-col">
	{#each spaces as space (space.id)}
		<Row
			value={words.tableCount(space.tables, formatNumber(space.tables))}
			aria-haspopup="menu"
			onclick={(event) => {
				picked = space.id;
				anchor = event.currentTarget as HTMLElement;
				open = true;
			}}
		>
			{space.name}
		</Row>
	{/each}
	<Row icon="plus" onclick={() => (creating = true)}>{words.newSpace}</Row>
</div>

<SpaceActions space={picked} bind:open {anchor} />
<NameSheet
	bind:open={creating}
	title={words.newSpace}
	placeholder={words.spacePlaceholder}
	onsave={addSpace}
/>
