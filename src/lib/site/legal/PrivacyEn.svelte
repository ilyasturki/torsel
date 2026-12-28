<script lang="ts">
	import { CONTACT, LEGAL_NAME } from '../site.ts';
	import LegalSection from './LegalSection.svelte';

	const link = 'text-ink underline underline-offset-2';
</script>

<p class="max-w-prose text-lg text-ink-3">
	{LEGAL_NAME}, in France, runs Torsel and uses your data to provide the service.
</p>

<LegalSection title="Your data">
	<p>
		With no account, your tables stay on your device. With an account, a server at Hetzner, in
		Finland, keeps your email address, your tables, your images and your conversations while the
		account exists; an image you remove or a conversation you delete is erased after 30 days.
	</p>
	<p>
		In your browser, the site keeps a cookie for your session once you sign in and, if you pick a
		language at the foot of a page, another that remembers it for a year.
	</p>
</LegalSection>

<LegalSection title="Who receives it">
	<p>
		Anthropic, in the United States, runs the AI and receives what you write to it and what it reads
		of your tables. Emails go through Brevo, traffic through Cloudflare, and Google is involved if
		you sign in with Google.
	</p>
	<p>
		To look up a fact or a picture, the AI may send a title, a name or a few words from your tables
		to sites like Wikipedia or TMDB. You can choose “Always ask” in Settings, except for web search
		and record lookups.
	</p>
</LegalSection>

<LegalSection title="Audience measurement">
	<p>
		Torsel counts visits and how the app is used with Umami, on its own server, without what your
		tables hold.
	</p>
</LegalSection>

<LegalSection title="Your rights">
	<p>
		To see, get, correct or delete your data, limit its use or object to it, write to
		<a class={link} href="mailto:{CONTACT}">{CONTACT}</a>. You can also complain to the
		<a class={link} href="https://www.cnil.fr">CNIL</a>, the French authority.
	</p>
</LegalSection>
