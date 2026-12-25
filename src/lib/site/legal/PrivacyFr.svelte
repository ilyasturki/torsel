<script lang="ts">
	import { CONTACT, LEGAL_NAME } from '../site.ts';
	import LegalSection from './LegalSection.svelte';

	const link = 'text-ink underline underline-offset-2';
</script>

<p class="max-w-prose text-lg text-ink-3">
	{LEGAL_NAME}, en France, édite Torsel. Un serveur que tu héberges toi-même relève de toi.
</p>

<LegalSection title="Tes données">
	<p>
		Sans compte, tes tables restent sur ton appareil. Avec un compte, le serveur, chez Hetzner en
		Finlande, garde ton adresse e-mail, une empreinte de ton mot de passe, tes sessions, tes tables
		et leurs images, tes conversations, les adresses que tu invites et les clés que tu confies. Il
		retient un moment l’adresse IP des connexions ratées.
	</p>
</LegalSection>

<LegalSection title="À qui elles vont">
	<p>
		À Anthropic, aux États-Unis, qui fait tourner l’IA : ce que tu écris à l’assistant et ce que
		l’IA lit de tes tables. Une adresse douteuse qu’une IA veut ouvrir, même une IA que tu as
		connectée, peut aussi lui être montrée. Ses
		<a class={link} href="https://www.anthropic.com/legal/commercial-terms">conditions</a> excluent d’entraîner
		ses modèles avec.
	</p>
	<p>
		Pour chercher une information ou une image, l’IA peut envoyer un titre, un nom ou quelques mots
		de tes tables à des sites comme Wikipédia ou TMDB. Tu peux choisir « Toujours demander » dans
		les Réglages, sauf pour la recherche web et la recherche de fiches.
	</p>
	<p>
		Un champ qui suggère un lieu, un livre ou un film envoie ce que tu y tapes à des bases comme
		OpenStreetMap ou Open Library. Pour une demande faite à l’assistant, le serveur de Torsel ouvre
		les pages utiles. Il appelle aussi les liens et services que tu connectes. Ces sites voient le
		serveur, jamais ton appareil.
	</p>
	<p>
		Les e-mails passent par Brevo et le trafic par Cloudflare. Google intervient si tu te connectes
		avec Google, et reçoit un lieu si tu appuies sur « Ouvrir dans Maps ».
	</p>
	<p>
		Les gens et les apps à qui tu ouvres une table ou une vue voient ce que tu leur montres, et un
		partage montre ton e-mail. Rien n’est vendu, aucune publicité.
	</p>
</LegalSection>

<LegalSection title="Mesure d’audience">
	<p>
		Torsel compte les visites et l’usage de l’app avec Umami, sur son serveur : pages, appareil,
		pays, gestes et erreurs, jamais le contenu de tes tables ni ton adresse IP. Le seul cookie sert
		à rester connecté.
	</p>
</LegalSection>

<LegalSection title="Supprimer, exporter, écrire">
	<p>
		Les Réglages exportent tes tables en JSON. Elles restent tant que tu as un compte ; une image
		retirée ou une conversation supprimée s’efface après 30 jours.
	</p>
	<p>
		Pour supprimer ton compte, voir ou corriger tes données, limiter leur usage ou t’y opposer,
		écris à <a class={link} href="mailto:{CONTACT}">{CONTACT}</a>. Elles servent à te fournir le
		service. Tu peux aussi saisir la <a class={link} href="https://www.cnil.fr">CNIL</a>.
	</p>
</LegalSection>
