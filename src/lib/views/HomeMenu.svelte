<script lang="ts">
	import { goto } from '$app/navigation';

	import { app } from '#lib/client/app.svelte.ts';
	import { SETTINGS } from '#lib/client/nav.ts';
	import { shell, startTable } from '#lib/client/shell.svelte.ts';
	import { common } from '#lib/i18n/common.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import Dialog from '#lib/ui/Dialog.svelte';
	import type { IconName } from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';
	import Row from '#lib/ui/Row.svelte';

	let open = $state(false);

	const bases = $derived.by(() => {
		void app.version;
		return app.ws.bases();
	});

	const items = $derived<{ label: string; icon: IconName; act: () => void }[]>([
		// Which base a new table goes to is only a question when there are several.
		...(bases.length > 1
			? bases.map(({ id, name }) => ({
					label: words.newTableIn(name),
					icon: 'plus' as const,
					act: () => startTable(id)
				}))
			: [{ label: words.newTable, icon: 'plus' as const, act: () => startTable() }]),
		{
			label: words.importFile,
			icon: 'arrow-down',
			act: () => (shell.importing = { into: null })
		},
		{ label: shellWords.settings, icon: 'settings', act: () => void goto(SETTINGS) }
	]);
</script>

{#if wide.current}
	<Menu bind:open label={common.more} align="end">
		{#snippet trigger(props)}
			<IconButton {...props} icon="more" label={common.more} tooltip={false} />
		{/snippet}
		{#each items as item (item.label)}
			<MenuItem icon={item.icon} onSelect={item.act}>
				<span class="max-w-80 truncate">{item.label}</span>
			</MenuItem>
		{/each}
	</Menu>
{:else}
	<IconButton icon="more" label={common.more} tooltip={false} onclick={() => (open = true)} />
	<Dialog bind:open title={shellWords.tables} readFirst>
		<div class="-mx-4 flex flex-col items-stretch">
			{#each items as item (item.label)}
				<Row
					icon={item.icon}
					onclick={() => {
						open = false;
						item.act();
					}}
				>
					{item.label}
				</Row>
			{/each}
		</div>
	</Dialog>
{/if}
