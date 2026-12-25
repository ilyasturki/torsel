<script lang="ts">
	import { CONTACT, LEGAL_NAME, LEGAL_REGISTRATION, PUBLISHER } from '../site.ts';
	import LegalSection from './LegalSection.svelte';

	const link = 'text-ink underline underline-offset-2';
</script>

<LegalSection title="Éditeur">
	<p>
		{LEGAL_NAME}, entrepreneur individuel<br />
		{PUBLISHER.address}<br />
		{LEGAL_REGISTRATION}<br />
		{PUBLISHER.register}<br />
		{PUBLISHER.vat}
	</p>
	<p>
		<a class={link} href="mailto:{CONTACT}">{CONTACT}</a><br />
		{PUBLISHER.phone}
	</p>
</LegalSection>

<LegalSection title="Directeur de la publication">
	<p>Ilyas Turki</p>
</LegalSection>

<LegalSection title="Hébergeur">
	<p>
		Hetzner Online GmbH<br />
		Industriestr. 25, 91710 Gunzenhausen, Allemagne<br />
		+49 (0)9831 505-0<br />
		<a class={link} href="https://www.hetzner.com">hetzner.com</a>
	</p>
</LegalSection>
