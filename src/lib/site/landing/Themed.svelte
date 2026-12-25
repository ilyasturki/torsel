<script lang="ts">
	import { DARK, picture } from './pictures.ts';

	let {
		light,
		dark,
		width,
		height,
		alt
	}: { light: string; dark: string; width: number; height: number; alt: string } = $props();
</script>

<picture>
	<source media={DARK} srcset={picture(dark)} />
	<img src={picture(light)} {width} {height} {alt} loading="lazy" />
</picture>
