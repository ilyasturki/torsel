<script lang="ts">
	import { HOST_PHONE, LEGAL_NAME, PUBLISHER, telephone } from '../site.ts';
	import LegalSection from './LegalSection.svelte';

	const link = 'text-ink underline underline-offset-2';
</script>

<LegalSection title="Publisher">
	<p>
		{LEGAL_NAME}, sole trader<br />
		{PUBLISHER.address}<br />
		{PUBLISHER.siret}<br />
		{PUBLISHER.vat.en}
	</p>
	<p>
		<a class={link} href="mailto:{PUBLISHER.email}">{PUBLISHER.email}</a><br />
		<a class={link} href={telephone(PUBLISHER.phone)}>{PUBLISHER.phone}</a>
	</p>
</LegalSection>

<LegalSection title="Publication director">
	<p>Ilyas Turki</p>
</LegalSection>

<LegalSection title="Host">
	<p>
		Hetzner Online GmbH<br />
		Industriestr. 25, 91710 Gunzenhausen, Germany<br />
		<a class={link} href={telephone(HOST_PHONE)}>{HOST_PHONE}</a>
	</p>
</LegalSection>
