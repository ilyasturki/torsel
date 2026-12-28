<script lang="ts">
	import { DARK, PHONE, picture } from './pictures.ts';

	let { name, alt = '', lazy = false }: { name: string; alt?: string; lazy?: boolean } = $props();
</script>

<!-- The picture, and under it its last line of light carried on, so the page has one ground. -->
<div class="landing-light">
	<i class="landing-foot"></i>
	<picture class="landing-door">
		<source media="{PHONE} and {DARK}" srcset={picture(`${name}-phone-night`)} />
		<source media={PHONE} srcset={picture(`${name}-phone-day`)} />
		<source media={DARK} srcset={picture(`${name}-desktop-night`)} />
		<img
			src={picture(`${name}-desktop-day`)}
			{alt}
			loading={lazy ? 'lazy' : 'eager'}
			fetchpriority={lazy ? 'auto' : 'high'}
		/>
	</picture>
</div>
