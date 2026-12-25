<script lang="ts">
	import { CONTACT, LEGAL_NAME, SITE_HOST } from '../site.ts';
	import LegalSection from './LegalSection.svelte';

	const link = 'text-ink underline underline-offset-2';
</script>

<p class="max-w-prose text-lg text-ink-3">
	Cette page concerne {SITE_HOST}, exploité par {LEGAL_NAME}. Un serveur que tu héberges toi-même
	relève de toi, et cette page ne s’y applique pas.
</p>

<LegalSection title="Sans compte">
	<p>
		L’app tourne dans ton navigateur. Tes tables sont stockées dans ce navigateur et rien de ce que
		tu saisis n’est envoyé à un serveur. L’app Android fonctionne de la même façon tant que tu ne la
		connectes pas à un serveur.
	</p>
	<p>
		Le navigateur garde aussi les fichiers de l’app, pour qu’elle s’ouvre sans connexion. Ces
		fichiers ne contiennent aucune de tes données.
	</p>
	<p>
		Effacer les données du site dans le navigateur supprime ces tables : exporte-les depuis les
		Réglages si tu veux en garder une copie.
	</p>
</LegalSection>

<LegalSection title="Avec un compte">
	<p>
		Un compte ajoute la synchronisation et l’assistant. Le serveur stocke ton adresse e-mail, une
		empreinte de ton mot de passe si tu en as défini un et les jetons de session de tes appareils.
		Tes tables, champs, vues et lignes sont copiés sur le serveur pour que tes appareils se
		synchronisent.
	</p>
	<p>
		Ces données servent à faire tourner le service et à rien d’autre. Elles ne sont ni vendues ni
		utilisées pour de la publicité.
	</p>
</LegalSection>

<LegalSection title="Images">
	<p>
		Avec un compte, une image que tu ajoutes est copiée sur le serveur, pour que tes appareils la
		voient. Si tu l’ajoutes depuis une adresse web, le serveur de Torsel la télécharge une fois : le
		site voit le serveur, jamais ton appareil. Une image retirée de sa ligne est supprimée du
		serveur 30 jours plus tard. Une ligne ou une table supprimée garde ses images, pour être
		restaurée avec elles.
	</p>
</LegalSection>

<LegalSection title="L’assistant">
	<p>
		L’assistant s’exécute quand tu l’ouvres ou que tu lui demandes quelque chose. Tes messages et
		les données de table qu’il lit pour te répondre, ou pour te proposer une demande quand tu
		l’ouvres sur une table, sont envoyés à Anthropic, qui fait tourner le modèle. Un champ que tu
		fais remplir par l’IA envoie, pour chaque ligne remplie, les champs que sa consigne nomme, y
		compris pour les nouvelles lignes si tu le choisis. Quand une demande ou un remplissage a besoin
		du web, il cherche avec la recherche web d’Anthropic, qui reçoit les mots cherchés. Pour une
		demande faite à l’assistant, le serveur de Torsel ouvre aussi les pages qu’il lit pour toi : le
		site voit le serveur, jamais ton appareil. Quand l’assistant ou un client MCP veut ouvrir une
		adresse que tu n’as ni écrite ni approuvée, le serveur la compare d’abord à tes tables, chez
		lui. Une page que la recherche web de l’assistant vient de trouver s’ouvre sans ce contrôle.
		S’il reste un doute, il envoie à Anthropic cette adresse, l’action prévue et, dans l’assistant,
		tes trois derniers messages, sans y joindre tes tables ni le contenu des pages. Avec « Toujours
		demander », dans les Réglages, cet envoi n’a pas lieu et c’est toi qui réponds. Selon les
		<a class={link} href="https://www.anthropic.com/legal/commercial-terms">
			conditions commerciales d’Anthropic
		</a>, ce contenu ne sert pas à entraîner ses modèles. Si tu n’ouvres jamais l’assistant, ne fais
		remplir aucun champ par l’IA et ne relies aucun client MCP, rien ne part chez Anthropic. Une
		conversation que tu supprimes peut être restaurée pendant 30 jours, puis le serveur l’efface.
	</p>
	<p>
		Par défaut, l’assistant ou un client MCP peut envoyer un contenu de tes tables, sans te
		demander, à une liste fixe de sites, pour y chercher ou y prendre une image : un titre, un nom,
		un nombre, une date, un mot d’une note. Ces sites sont Wikipédia, Wiktionnaire, Wikidata,
		Wikimedia Commons, TMDB, IMDb, Amazon (images), Open Library, Letterboxd (images), Open Food
		Facts, MusicBrainz, Spotify (images), Apple (images), YouTube (images), IGDB (images), GitHub,
		MDN et data.gouv.fr. Ils voient le serveur de Torsel, jamais ton appareil ni ton compte. Un mot
		de passe, une clé, un identifiant de connexion ou la partie secrète d’un lien privé, quand le
		serveur les reconnaît, ne partent pas sans ton accord. Pour tout autre site, un contenu de tes
		tables que le serveur reconnaît attend ton accord. Pour ne rien envoyer ainsi, choisis
		« Toujours demander » dans les Réglages, à « Quand l’IA ouvre un lien » : seules les adresses
		que tu as écrites ou approuvées s’ouvrent alors. Ce choix ne change pas la recherche web
		d’Anthropic ni les suggestions de noms ci-dessous.
	</p>
</LegalSection>

<LegalSection title="Suggestions de noms">
	<p>
		Un champ peut suggérer des lieux, des adresses, des aliments, des livres ou des films pendant
		que tu y tapes, et l’assistant ou un client MCP peuvent en chercher. Le serveur de Torsel
		interroge alors le service, avec ce qui a été tapé ou le code-barres, la langue et, pour les
		lieux et les adresses, le point autour duquel chercher. L’IGN, l’institut géographique français,
		peut recevoir ce point seul, pour savoir dans quelle commune il se trouve. Les services
		interrogés :
	</p>
	<ul class="list-disc pl-5">
		<li>
			les lieux : Photon et Overpass (OpenStreetMap), et le registre français des entreprises
			(recherche-entreprises.api.gouv.fr, de l’Annuaire des Entreprises) ;
		</li>
		<li>les adresses : la Base Adresse Nationale (data.geopf.fr, tenu par l’IGN) et Photon ;</li>
		<li>les aliments, les livres et les films : Open Food Facts, Open Library et Wikidata.</li>
	</ul>
	<p>
		Ces services voient le serveur de Torsel, jamais ton appareil ni ton compte. Le serveur cherche
		aussi dans la table d’aliments Ciqual, qu’il héberge lui-même. « Ouvrir dans Maps », sur une
		ligne, ouvre Google Maps dans ton navigateur avec le nom du lieu ou le titre de la ligne et son
		adresse : ils partent alors de ton appareil vers Google, seulement quand tu appuies.
	</p>
</LegalSection>

<LegalSection title="E-mail et Google">
	<p>
		Les liens et codes de connexion, et les invitations à une table partagée, passent par Brevo, qui
		reçoit l’adresse du destinataire et le message.
	</p>
	<p>
		Si tu choisis de te connecter avec Google, Google transmet à Torsel ton adresse e-mail et le
		fait qu’elle est vérifiée. Torsel n’exige jamais de compte Google.
	</p>
</LegalSection>

<LegalSection title="Clients MCP et API">
	<p>
		Avec un jeton créé dans les Réglages, le client MCP ou le programme qui utilise l’API à qui tu
		le donnes peut lire tes données, ou les lire et les modifier, selon ton choix. Une app que tu
		relies en te connectant à Torsel, comme Claude ou ChatGPT, n’accède à tes données qu’une fois
		que tu l’as autorisée dans Torsel, et tu peux alors limiter cet accès à la lecture. Ce qu’un
		client fait de tes données se règle entre toi et son éditeur. Tu peux révoquer un jeton ou une
		app connectée dans les Réglages à tout moment.
	</p>
</LegalSection>

<LegalSection title="Services connectés">
	<p>
		Tu peux connecter un service de recherche de ton choix, dans les Réglages ou en approuvant ce
		que propose l’assistant ou un client MCP. Quand tu tapes dans un champ qui s’en sert, ou quand
		l’assistant ou un client MCP y fait une recherche, le serveur de Torsel envoie les mots
		cherchés, et la clé que tu as donnée s’il en faut une, à l’adresse de ce site et nulle part
		ailleurs. Avant que tu approuves une proposition, le serveur l’a déjà essayée une fois, sans
		clé, avec un mot choisi par l’assistant. La clé est chiffrée, n’est plus jamais montrée, et
		disparaît quand tu supprimes ton compte, ou dès qu’une connexion retirée ne peut plus être
		rétablie. Ce que le site conserve dépend de ses propres règles.
	</p>
</LegalSection>

<LegalSection title="Tables liées">
	<p>
		Quand tu lies une table à une adresse web, le serveur de Torsel va la chercher pour toi, quand
		tu le demandes et au rythme que tu choisis. Le site lié voit le serveur de Torsel, jamais ton
		appareil. Une clé que tu donnes pour cette adresse est chiffrée sur le serveur et ne sert que
		pour elle. Elle ne s’affiche plus jamais, et elle est supprimée quand tu arrêtes de synchroniser
		la table ou supprimes ton compte.
	</p>
</LegalSection>

<LegalSection title="Tables partagées">
	<p>
		Quand tu partages une table avec une adresse e-mail, le compte qui prouve que cette adresse est
		à lui voit d’abord ton adresse e-mail et le nom de la table. S’il accepte, il voit ses champs,
		ses vues, ses lignes et ses images. Il peut modifier les lignes si tu le permets. L’e-mail
		d’invitation donne ton adresse et le nom de la table. La fenêtre de partage te dit si cette
		personne a accepté ou refusé. Le serveur garde l’adresse invitée et cette réponse jusqu’à ce que
		tu la retires de la table ou que tu supprimes ton compte. Ce que cette personne copie ailleurs,
		ou fait lire à son assistant ou à son client MCP, ne dépend plus de toi.
	</p>
	<p>
		Quand tu retires quelqu’un, la table quitte ses appareils à leur prochaine synchronisation.
		Quand tu supprimes une ligne d’une table partagée avec toi, son propriétaire voit ton adresse
		e-mail à côté.
	</p>
</LegalSection>

<LegalSection title="Vues publiées">
	<p>
		Quand tu publies une vue, toute personne qui a son lien peut la voir sans compte, en lecture
		seule : les lignes, les champs et les images que la vue montre, et rien d’autre de la table. Le
		lien ne se devine pas, et les moteurs de recherche sont priés de ne pas l’indexer. Tu peux
		arrêter la publication à tout moment, et le lien cesse alors de marcher.
	</p>
</LegalSection>

<LegalSection title="Cookies et suivi">
	<p>
		Il y a un seul cookie, <code class="font-mono text-sm">torsel_session</code>, posé à la
		connexion pour que ta session reste ouverte. Torsel n’a ni publicité, ni script tiers.
	</p>
	<p>
		Le site compte ses visites avec Umami, qui tourne sur le même serveur que Torsel et ne pose
		aucun cookie. Il retient la page, le site d’où tu viens, ton navigateur, ton type d’appareil et
		ton pays, jamais ton adresse IP. Dans l’app, une page est retenue par son type d’écran, jamais
		avec le nom d’une table.
	</p>
	<p>Avec un compte, l’app, sur le web et sur Android, compte aussi comment elle est utilisée :</p>
	<ul class="list-disc pl-5">
		<li>chaque type d’écran ouvert ;</li>
		<li>
			chaque ligne ajoutée : depuis le formulaire, la fiche d’une nouvelle ligne ou la grille, le
			nombre d’appuis, les secondes avant le premier, puis de celui-ci à « Ajouter » ;
		</li>
		<li>
			une ligne modifiée, supprimée ou annulée dans la minute qui suit son ajout, et cette
			suppression annulée à son tour ;
		</li>
		<li>
			un formulaire quitté avec quelque chose de tapé ou de choisi mais sans ligne ajoutée, avec les
			mêmes appuis et secondes ;
		</li>
		<li>une liste de choix ou un calendrier fermés sans rien choisir ;</li>
		<li>l’assistant ouvert, les secondes qu’il a mises à répondre, ou pourquoi il a refusé ;</li>
		<li>une action refusée : de quel type, et pour quel type de raison ;</li>
		<li>une action qui a pris plus d’une seconde : de quel type, et combien de temps ;</li>
		<li>une erreur dans le code de Torsel : son type, et le fichier, la ligne et la colonne.</li>
	</ul>
	<p>
		Chacun part avec son heure et son ordre, un identifiant aléatoire tiré à chaque lancement de
		l’app, le type d’écran, web ou Android, et la version de l’app. Jamais un nom, une valeur, le
		titre d’une table ni ce que tu tapes. Sans connexion, ils attendent sur ton appareil, une
		semaine au plus.
	</p>
	<p>
		Le serveur de Torsel les envoie à Umami et y ajoute les siens : un compte créé (avec Google ou
		un e-mail, depuis le web ou l’app), une table créée et des lignes ajoutées, chaque fois avec ce
		qui l’a fait (tes appareils, l’assistant, un client MCP, l’API ou une adresse liée). Tous sont
		liés à un identifiant de compte aléatoire, jamais à ton adresse e-mail ni à ton adresse IP.
	</p>
</LegalSection>

<LegalSection title="Hébergement et journaux">
	<p>
		Le serveur est hébergé chez Hetzner, en Finlande, et le trafic y passe par Cloudflare. Le proxy
		inverse n’écrit aucun journal d’accès. L’app journalise les erreurs pour les diagnostiquer et
		compte en mémoire les connexions échouées par adresse IP pour freiner les tentatives sur les
		mots de passe.
	</p>
</LegalSection>

<LegalSection title="Tes droits">
	<p>
		Tu peux demander à accéder à tes données, à les corriger, à les supprimer ou à les récupérer, ou
		t’opposer à leur traitement. Les Réglages exportent en JSON tout ce qui se trouve sur ton
		appareil. Pour supprimer ton compte et la copie de tes données sur le serveur, écris à
		<a class={link} href="mailto:{CONTACT}">{CONTACT}</a>.
	</p>
	<p>
		Les données personnelles sont traitées pour fournir le service que tu as demandé. Tu peux aussi
		saisir la <a class={link} href="https://www.cnil.fr">CNIL</a>.
	</p>
</LegalSection>
