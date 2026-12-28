<script lang="ts">
	import { CONTACT, LEGAL_NAME } from '../site.ts';
	import LegalSection from './LegalSection.svelte';

	const link = 'text-ink underline underline-offset-2';
</script>

<p class="max-w-prose text-lg text-ink-3">
	{LEGAL_NAME}, en France, édite Torsel et utilise tes données pour te fournir le service.
</p>

<LegalSection title="Tes données">
	<p>
		Sans compte, tes tables restent sur ton appareil. Avec un compte, un serveur chez Hetzner, en
		Finlande, garde ton adresse e-mail, tes tables, tes images et tes conversations tant que ton
		compte existe ; une image retirée ou une conversation supprimée s’efface après 30 jours.
	</p>
	<p>
		Dans ton navigateur, le site garde un cookie pour ta session quand tu es connecté et, si tu
		choisis la langue en bas d’une page, un autre qui s’en souvient pendant un an.
	</p>
</LegalSection>

<LegalSection title="Qui les reçoit">
	<p>
		Anthropic, aux États-Unis, fait tourner l’IA et reçoit ce que tu lui écris et ce qu’elle lit de
		tes tables. Les e-mails passent par Brevo, le trafic par Cloudflare, et Google intervient si tu
		te connectes avec Google.
	</p>
	<p>
		Pour chercher une information ou une image, l’IA peut envoyer un titre, un nom ou quelques mots
		de tes tables à des sites comme Wikipédia ou TMDB. Tu peux choisir « Toujours demander » dans
		les Réglages, sauf pour la recherche web et la recherche de fiches.
	</p>
</LegalSection>

<LegalSection title="Mesure d’audience">
	<p>
		Torsel compte les visites et l’usage de l’app avec Umami, sur son serveur, sans le contenu de
		tes tables.
	</p>
</LegalSection>

<LegalSection title="Tes droits">
	<p>
		Pour voir, récupérer, corriger ou supprimer tes données, limiter leur usage ou t’y opposer,
		écris à <a class={link} href="mailto:{CONTACT}">{CONTACT}</a>. Tu peux aussi saisir la
		<a class={link} href="https://www.cnil.fr">CNIL</a>.
	</p>
</LegalSection>
