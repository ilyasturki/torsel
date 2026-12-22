<script lang="ts">
	import { fields as words } from '#lib/i18n/fields.ts';

	let { href, class: extra = '' }: { href: string; class?: string } = $props();
</script>

<a
	{href}
	target="_blank"
	rel="noopener noreferrer"
	title={href}
	class="underline decoration-edge underline-offset-2 hover:decoration-ink {extra}"
>
	{words.open}
</a>
