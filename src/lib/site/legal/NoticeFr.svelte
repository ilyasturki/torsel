<script lang="ts">
	import { HOST_PHONE, LEGAL_NAME, PUBLISHER, telephone } from '../site.ts';
	import LegalSection from './LegalSection.svelte';

	const link = 'text-ink underline underline-offset-2';
</script>

<LegalSection title="Éditeur">
	<p>
		{LEGAL_NAME}, entrepreneur individuel<br />
		{PUBLISHER.address}<br />
		{PUBLISHER.siret}<br />
		{PUBLISHER.vat.fr}
	</p>
	<p>
		<a class={link} href="mailto:{PUBLISHER.email}">{PUBLISHER.email}</a><br />
		<a class={link} href={telephone(PUBLISHER.phone)}>{PUBLISHER.phone}</a>
	</p>
</LegalSection>

<LegalSection title="Directeur de la publication">
	<p>Ilyas Turki</p>
</LegalSection>

<LegalSection title="Hébergeur">
	<p>
		Hetzner Online GmbH<br />
		Industriestr. 25, 91710 Gunzenhausen, Allemagne<br />
		<a class={link} href={telephone(HOST_PHONE)}>{HOST_PHONE}</a>
	</p>
</LegalSection>
