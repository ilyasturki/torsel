<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { SETTINGS } from '#lib/client/nav.ts';
	import { shell, startTable } from '#lib/client/shell.svelte.ts';
	import { common } from '#lib/i18n/common.ts';
	import { home as words } from '#lib/i18n/home.ts';
	import { shell as shellWords } from '#lib/i18n/shell.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { wide } from '#lib/ui/media.svelte.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import MenuItem from '#lib/ui/MenuItem.svelte';

	let open = $state(false);

	const bases = $derived.by(() => {
		void app.version;
		return app.ws.bases();
	});
	// Which base a new table goes to is only a question when there are several.
	const several = $derived(bases.length > 1);

	function run(action: () => void): void {
		open = false;
		action();
	}
</script>

{#if wide.current}
	{#if several}
		<Menu bind:open label={common.more} align="end">
			{#snippet trigger(props)}
				<IconButton {...props} icon="more" label={common.more} tooltip={false} />
			{/snippet}
			{#each bases as base (base.id)}
				<MenuItem icon="plus" onSelect={() => startTable(base.id)}>
					<span class="max-w-80 truncate">{words.newTableIn(base.name)}</span>
				</MenuItem>
			{/each}
		</Menu>
	{/if}
{:else}
	<IconButton icon="more" label={common.more} tooltip={false} onclick={() => (open = true)} />
	<Dialog bind:open title={shellWords.tables}>
		<div class="-mx-2 flex flex-col items-stretch">
			{#if several}
				{#each bases as base (base.id)}
					<Button
						variant="ghost"
						class="min-w-0 justify-start"
						onclick={() => run(() => startTable(base.id))}
					>
						<span class="truncate">{words.newTableIn(base.name)}</span>
					</Button>
				{/each}
			{:else}
				<Button variant="ghost" class="justify-start" onclick={() => run(() => startTable())}>
					{words.newTable}
				</Button>
			{/if}
			<Button
				variant="ghost"
				class="justify-start"
				onclick={() => run(() => (shell.importing = { into: null }))}
			>
				{words.importFile}
			</Button>
			<a
				href={SETTINGS}
				class="inline-flex h-control items-center rounded-box px-3 font-medium text-ink-2 transition-colors motion hover:bg-tint hover:text-ink"
				onclick={() => (open = false)}
			>
				{shellWords.settings}
			</a>
		</div>
	</Dialog>
{/if}
