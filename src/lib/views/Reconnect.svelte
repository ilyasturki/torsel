<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { reconnect } from '#lib/client/reconnect.svelte.ts';
	import type { FieldDef } from '#lib/core/model.ts';
	import { fieldDef } from '#lib/core/workspace.ts';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { untrack } from 'svelte';

	import LookupSettings from './LookupSettings.svelte';

	const field = $derived.by(() => {
		void app.version;
		const rec = reconnect.field === null ? undefined : app.ws.live(reconnect.field);
		return rec === undefined ? undefined : fieldDef(rec);
	});
	// Kept while the sheet closes, so it does not empty under the motion.
	let shown = $state.raw<FieldDef>();
	$effect.pre(() => {
		if (field !== undefined) shown = field;
	});
	// Sheets stack in the order they mount: a new one each time lands over the row sheet asking for it.
	let openings = $state(0);
	$effect.pre(() => {
		if (reconnect.field !== null) untrack(() => (openings += 1));
	});
</script>

{#key openings}
	<Dialog
		bind:open={
			() => field !== undefined,
			(open) => {
				if (!open) reconnect.field = null;
			}
		}
		title={shown?.name ?? ''}
		readFirst
	>
		{#if shown}
			<LookupSettings field={shown} />
		{/if}
	</Dialog>
{/key}
