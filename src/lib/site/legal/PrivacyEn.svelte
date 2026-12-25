<script lang="ts">
	import { CONTACT, LEGAL_NAME } from '../site.ts';
	import LegalSection from './LegalSection.svelte';

	const link = 'text-ink underline underline-offset-2';
</script>

<p class="max-w-prose text-lg text-ink-3">
	{LEGAL_NAME}, in France, runs Torsel. A server you host yourself is yours to run.
</p>

<LegalSection title="Your data">
	<p>
		With no account, your tables stay on your device. With an account, the server, at Hetzner in
		Finland, keeps your email address, a hash of your password, your sessions, your tables and their
		images, your conversations, the addresses you invite and the keys you entrust to it. It holds
		the IP address of failed sign-ins for a while.
	</p>
</LegalSection>

<LegalSection title="Who receives it">
	<p>
		Anthropic, in the United States, which runs the AI: what you write to the assistant and what the
		AI reads of your tables. A doubtful address that an AI wants to open, even an AI you connected
		yourself, may also be shown to it. Its
		<a class={link} href="https://www.anthropic.com/legal/commercial-terms">terms</a> rule out training
		its models on any of this.
	</p>
	<p>
		To look up a fact or a picture, the AI may send a title, a name or a few words from your tables
		to sites like Wikipedia or TMDB. You can choose “Always ask” in Settings, except for web search
		and record lookups.
	</p>
	<p>
		A field that suggests a place, a book or a film sends what you type in it to databases like
		OpenStreetMap or Open Library. For a request to the assistant, Torsel’s server opens the pages
		it needs. It also calls the links and services you connect. These sites see the server, never
		your device.
	</p>
	<p>
		Emails go through Brevo and traffic through Cloudflare. Google is involved if you sign in with
		Google, and receives a place if you press “Open in Maps”.
	</p>
	<p>
		People and apps you open a table or a view to see what you show them, and sharing shows your
		email address. Nothing is sold, no advertising.
	</p>
</LegalSection>

<LegalSection title="Audience measurement">
	<p>
		Torsel counts visits and how the app is used with Umami, on its own server: pages, device,
		country, actions and errors, never what your tables hold nor your IP address. The only cookie
		keeps you signed in.
	</p>
</LegalSection>

<LegalSection title="Delete, export, write">
	<p>
		Settings export your tables as JSON. They stay as long as you have an account; an image you
		remove or a conversation you delete is erased after 30 days.
	</p>
	<p>
		To delete your account, see or correct your data, limit its use or object to it, write to
		<a class={link} href="mailto:{CONTACT}">{CONTACT}</a>. Your data is used to provide the service.
		You can also complain to the <a class={link} href="https://www.cnil.fr">CNIL</a>, the French
		authority.
	</p>
</LegalSection>
