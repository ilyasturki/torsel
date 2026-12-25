<script lang="ts">
	import type { Snippet } from 'svelte';

	import { DARK, picture } from './pictures.ts';

	let { id, title, children }: { id: string; title: string; children: Snippet } = $props();
</script>

<section class="relative z-10" aria-labelledby={id}>
	<picture class="site-light" aria-hidden="true">
		<source media={DARK} srcset={picture('door-night')} />
		<img src={picture('door-day')} alt="" loading="lazy" />
	</picture>
	<div
		class="site-piece mx-auto flex w-full max-w-page-gapped flex-col items-center gap-10 px-gutter py-16 lg:gap-14 lg:py-24"
	>
		<h2 {id} class="max-w-headline text-center text-title font-medium tighter text-balance">
			{title}
		</h2>
		{@render children()}
	</div>
</section>
