<script lang="ts">
	import { app } from '#lib/client/app.svelte.ts';
	import { formatValue } from '#lib/client/format.ts';
	import type { FieldDef, Value } from '#lib/core/model.ts';
	import { imagesOf } from '#lib/core/images.ts';
	import { isContact } from '#lib/core/model.ts';
	import { hrefOf, isAddress, ratingScale } from '#lib/core/values.ts';
	import { fields as words } from '#lib/i18n/fields.ts';
	import { images as imageWords } from '#lib/i18n/images.ts';
	import Chip from '#lib/ui/Chip.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Rating from '#lib/ui/Rating.svelte';
	import { touchArea } from '#lib/ui/styles.ts';

	import AddressLink from './AddressLink.svelte';
	import ImageThumb from './ImageThumb.svelte';

	let {
		field,
		value,
		wrap = false,
		whole = false,
		stars = false
	}: {
		field: FieldDef;
		value: Value | undefined;
		/** Room for three lines: text wraps, and tags flow onto further lines. */
		wrap?: boolean;
		/** The name that tells rows apart: it takes the lines it needs. */
		whole?: boolean;
		/** A scale past five takes too much room to be drawn: only where a click picks a star. */
		stars?: boolean;
	} = $props();

	const line = $derived(
		whole
			? 'line-clamp-6 min-w-0 wrap-anywhere hyphens-auto'
			: wrap
				? 'line-clamp-3 break-words'
				: 'truncate'
	);

	// Past three, a cell says how many more rather than shrink them.
	const SHOWN = 3;

	const colorOf = (name: string): string | null =>
		field.choices.find((choice) => choice.name === name)?.color ?? null;

	const title = $derived.by(() => {
		void app.version;
		return field.type === 'link' && typeof value === 'string' ? app.ws.rowTitle(value) : '';
	});
</script>

{#if value === null || value === undefined || value === ''}
	<span></span>
{:else if field.type === 'choice'}
	<Chip name={String(value)} color={colorOf(String(value))} {whole} />
{:else if field.type === 'choices' && Array.isArray(value)}
	<span class="flex min-w-0 items-center gap-1 overflow-hidden {wrap ? 'flex-wrap' : ''}">
		{#each value as name, at (at)}
			{@const color = colorOf(String(name))}
			<!-- Without pills, only a comma says where one plain choice ends. -->
			<span class="flex shrink-0 items-center">
				<Chip name={String(name)} {color} />{color === null && at < value.length - 1 ? ',' : ''}
			</span>
		{/each}
	</span>
{:else if field.type === 'image'}
	{@const images = imagesOf(value)}
	<span class="flex min-w-0 items-center gap-1 overflow-hidden">
		{#each images.slice(0, SHOWN) as image (image.id)}
			<ImageThumb base={field.base} {image} />
		{/each}
		{#if images.length > SHOWN}
			<span class="shrink-0 text-sm text-ink-3 tabular-nums">
				{imageWords.more(images.length - SHOWN)}
			</span>
		{/if}
	</span>
{:else if field.type === 'check'}
	{#if value === true || value === 1}
		<Icon name="check" label={words.checked} />
	{/if}
{:else if field.type === 'link'}
	<span class={line}>{title}</span>
{:else if field.type === 'rating' && typeof value === 'number' && (stars || ratingScale(field).max <= 5)}
	<Rating {...ratingScale(field)} {value} size="sm" />
{:else if isContact(field.type) && typeof value === 'string'}
	<a
		href={hrefOf(field.type, value)}
		target={field.type === 'url' ? '_blank' : undefined}
		rel="noopener noreferrer"
		class="{line} underline decoration-edge underline-offset-2 hover:decoration-ink {touchArea}"
	>
		{formatValue(field, value)}
	</a>
{:else if (field.type === 'text' || field.type === 'longtext' || field.type === 'formula') && isAddress(value)}
	<AddressLink href={value} class="{touchArea} pointer-coarse:-mx-1 pointer-coarse:px-1" />
{:else}
	<span class={line}>{formatValue(field, value)}</span>
{/if}
