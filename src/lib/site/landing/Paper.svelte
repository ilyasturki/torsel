<script lang="ts">
	import { page } from '$app/state';

	import Magnet from './Magnet.svelte';
	import { picture } from './pictures.ts';

	let {
		sheet,
		alt,
		width,
		height,
		pin = '-top-7 left-1/2 -translate-x-1/2',
		class: className = ''
	}: {
		sheet: 'slip' | 'runs' | 'weight' | 'books';
		alt: string;
		width: number;
		height: number;
		// Where the magnet holds the sheet, clear of its title.
		pin?: string;
		class?: string;
	} = $props();

	const locale = $derived(page.params.lang === 'fr' ? 'fr' : 'en');
</script>

<div class="relative shrink-0 {className}">
	<img
		src={picture(`${sheet}-${locale}`)}
		{alt}
		{width}
		{height}
		loading="lazy"
		class="block h-auto w-full cast dark:brightness-75 dark:sepia-25"
	/>
	<Magnet class="absolute w-20 rotate-3 {pin}" />
</div>
