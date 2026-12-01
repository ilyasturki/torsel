<script lang="ts" module>
	export type SegmentedItem = {
		id: string;
		label: string;
		href?: string;
		active?: boolean;
		onclick?: () => void;
	};
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		items,
		label,
		tone = 'inset',
		class: extra = '',
		after
	}: {
		items: SegmentedItem[];
		label: string;
		tone?: 'inset' | 'float' | 'line';
		class?: string;
		after?: Snippet;
	} = $props();

	function slide(node: HTMLElement): { destroy(): void } {
		const indicator = node.querySelector<HTMLElement>('[data-indicator]');
		const move = (): void => {
			const on = node.querySelector<HTMLElement>('[data-on="true"]');
			if (indicator === null) return;
			indicator.style.opacity = on === null ? '0' : '1';
			if (on !== null) {
				indicator.style.width = `${on.offsetWidth}px`;
				indicator.style.transform = `translateX(${on.offsetLeft}px)`;
				node.scrollTo({ left: on.offsetLeft - (node.clientWidth - on.offsetWidth) / 2 });
			}
		};
		const mutations = new MutationObserver(move);
		mutations.observe(node, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ['data-on']
		});
		const sizes = new ResizeObserver(move);
		sizes.observe(node);
		move();
		return {
			destroy() {
				mutations.disconnect();
				sizes.disconnect();
			}
		};
	}

	const shell = {
		inset: 'bg-tint rounded-panel p-0.5',
		float: 'bg-float shadow-float rounded-panel p-1',
		line: ''
	};
	const thumb = {
		inset: 'top-0 h-control rounded-box bg-float shadow-raised',
		float: 'top-0 h-control rounded-box bg-tint-2',
		line: 'bottom-0 h-0.5 bg-ink'
	};
	const size = { inset: 'h-control', float: 'h-control', line: 'h-10' };
</script>

<div class="inline-flex max-w-full {shell[tone]} {extra}" role="group" aria-label={label}>
	<div class="relative flex min-w-0 hide-scrollbar overflow-x-auto" use:slide>
		<i
			data-indicator
			class="pointer-events-none absolute left-0 transition-[transform,width] motion-slow {thumb[
				tone
			]}"
		></i>
		{#each items as item (item.id)}
			{#if item.href !== undefined}
				<a
					href={item.href}
					class="relative flex {size[
						tone
					]} shrink-0 items-center px-3 font-medium whitespace-nowrap transition-colors motion hover:text-ink {item.active
						? 'text-ink'
						: 'text-ink-2'}"
					data-on={item.active === true}
					aria-current={item.active ? 'page' : undefined}
					onclick={item.onclick}
				>
					{item.label}
				</a>
			{:else}
				<button
					type="button"
					class="relative flex {size[
						tone
					]} shrink-0 items-center px-3 font-medium whitespace-nowrap transition-colors motion hover:text-ink {item.active
						? 'text-ink'
						: 'text-ink-2'}"
					data-on={item.active === true}
					aria-pressed={item.active === true}
					onclick={item.onclick}
				>
					{item.label}
				</button>
			{/if}
		{/each}
	</div>
	{#if after}{@render after()}{/if}
</div>
