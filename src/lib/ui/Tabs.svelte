<script lang="ts">
	import { hold } from '#lib/client/hold.ts';

	import { focus } from './styles.ts';

	let {
		tabs,
		current,
		label,
		onpick,
		onhold,
		ondropon,
		accepts
	}: {
		tabs: readonly { id: string; name: string }[];
		current: string | undefined;
		label: string;
		onpick: (id: string) => void;
		/** A long press or a right click on a tab. */
		onhold?: (id: string, node: HTMLElement) => void;
		/** What is dragged of this type can be dropped on a tab other than the current one. */
		accepts?: string;
		ondropon?: (id: string, data: string) => void;
	} = $props();

	let over = $state<string>();

	const takes = (event: DragEvent, id: string): boolean =>
		accepts !== undefined && id !== current && event.dataTransfer?.types.includes(accepts) === true;

	function onkeydown(event: KeyboardEvent): void {
		const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		if (by === undefined) return;
		const at = tabs.findIndex((tab) => tab.id === current) + by;
		const next = tabs[at];
		if (next === undefined) return;
		event.preventDefault();
		onpick(next.id);
		const list = (event.currentTarget as HTMLElement).parentElement;
		(list?.children[at] as HTMLElement | undefined)?.focus();
	}

	const shown = (node: HTMLElement) => node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
</script>

<div class="flex min-w-0 hide-scrollbar gap-5 overflow-x-auto" role="tablist" aria-label={label}>
	{#each tabs as tab (tab.id)}
		{@const selected = tab.id === current}
		<button
			type="button"
			role="tab"
			aria-selected={selected}
			tabindex={selected ? 0 : -1}
			class="h-control max-w-64 shrink-0 truncate border-b-2 text-title font-semibold -outline-offset-2 transition-colors motion select-none {focus} {selected
				? 'border-accent text-ink'
				: 'border-transparent text-ink-3 hover:text-ink'} {over === tab.id ? 'bg-tint-2' : ''}"
			onclick={() => onpick(tab.id)}
			{onkeydown}
			{@attach selected ? shown : undefined}
			{@attach onhold ? hold((node) => onhold(tab.id, node)) : undefined}
			ondragover={(event) => {
				if (!takes(event, tab.id)) return;
				event.preventDefault();
				over = tab.id;
			}}
			ondragleave={() => (over = undefined)}
			ondrop={(event) => {
				over = undefined;
				if (accepts === undefined || !takes(event, tab.id)) return;
				event.preventDefault();
				ondropon?.(tab.id, event.dataTransfer?.getData(accepts) ?? '');
			}}
		>
			{tab.name}
		</button>
	{/each}
</div>
