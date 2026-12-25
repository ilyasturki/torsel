<script lang="ts">
	import { CONTACT, LEGAL_NAME, SITE_HOST } from '../site.ts';
	import LegalSection from './LegalSection.svelte';

	const link = 'text-ink underline underline-offset-2';
</script>

<p class="max-w-prose text-lg text-ink-3">
	This page covers {SITE_HOST}, run by {LEGAL_NAME}. A server you host yourself is yours to run, and
	this page does not apply to it.
</p>

<LegalSection title="With no account">
	<p>
		The app runs in your browser. Your tables live in this browser's storage and nothing you enter
		is sent to a server. The Android app works the same way until you connect it to one.
	</p>
	<p>
		The browser also keeps the app's own files, so it opens with no connection. Those files hold
		none of your data.
	</p>
	<p>
		Clearing the browser's site data deletes those tables, so export them from Settings if you want
		a copy.
	</p>
</LegalSection>

<LegalSection title="With an account">
	<p>
		An account adds sync and the assistant. The server stores your email address, a hash of your
		password if you set one, and the session tokens of your devices. Your tables, fields, views and
		rows are copied to the server so your devices can sync.
	</p>
	<p>
		This data runs the service and nothing else. It is not sold, and it is not used for advertising.
	</p>
</LegalSection>

<LegalSection title="Images">
	<p>
		With an account, an image you add is copied to the server so your devices can show it. If you
		add it from a web address, Torsel’s server downloads it once: the site sees the server, never
		your device. An image taken out of its row is deleted from the server 30 days later. A deleted
		row or table keeps its images, so it can be restored with them.
	</p>
</LegalSection>

<LegalSection title="The assistant">
	<p>
		The assistant runs when you open it or ask it something. Your messages, and the table data it
		reads to answer you or to suggest a request when you open it on a table, are sent to Anthropic,
		which runs the model. A field you set to fill with AI sends, for each row it fills, the fields
		its prompt names, also for new rows when you choose so. When a request or a fill needs the web,
		it searches through Anthropic's web search, which receives the search words. For a request to
		the assistant, Torsel’s server also opens the pages it reads for you: the site sees the server,
		never your device. When the assistant or an MCP client wants to open an address you neither
		wrote nor approved, the server first compares it with your tables, on its own. A page the
		assistant’s web search just found opens without this check. If a doubt remains, it sends
		Anthropic that address, the action planned and, in the assistant, your last three messages,
		without your tables or the content of pages. With “Always ask”, in Settings, nothing is sent for
		this and you answer yourself. Under
		<a class={link} href="https://www.anthropic.com/legal/commercial-terms">
			Anthropic's commercial terms
		</a>
		that content is not used to train its models. If you never open the assistant, set a field to fill
		with AI or connect an MCP client, nothing goes to Anthropic. A thread you delete can be restored for
		30 days, then the server deletes it.
	</p>
	<p>
		By default, the assistant or an MCP client can send something from your tables, without asking
		you, to a fixed list of sites, to search them or take a picture from them: a title, a name, a
		number, a date, a word of a note. These sites are Wikipedia, Wiktionary, Wikidata, Wikimedia
		Commons, TMDB, IMDb, Amazon (images), Open Library, Letterboxd (images), Open Food Facts,
		MusicBrainz, Spotify (images), Apple (images), YouTube (images), IGDB (images), GitHub, MDN and
		data.gouv.fr. They see Torsel’s server, never your device or your account. A password, a key, a
		sign-in or the private part of a link, when the server recognizes it, does not leave without
		your approval. For any other site, table content the server recognizes waits for your approval.
		To send nothing this way, choose “Always ask” in Settings, under “When AI opens a link”: only
		the addresses you wrote or approved then open. This choice does not change Anthropic’s web
		search or the suggestions for names below.
	</p>
</LegalSection>

<LegalSection title="Suggestions for names">
	<p>
		A field can suggest places, addresses, foods, books or films as you type in it, and the
		assistant or an MCP client can look one up. Torsel’s server then asks the service, with what was
		typed or the barcode, the language, and for places and addresses the point to search around.
		IGN, the French mapping institute, may receive that point alone, to tell which town it is in.
		The services asked:
	</p>
	<ul class="list-disc pl-5">
		<li>
			places: Photon and Overpass (OpenStreetMap), and the French company register
			(recherche-entreprises.api.gouv.fr, from the Annuaire des Entreprises);
		</li>
		<li>addresses: the Base Adresse Nationale (data.geopf.fr, run by IGN), and Photon;</li>
		<li>foods, books and films: Open Food Facts, Open Library and Wikidata.</li>
	</ul>
	<p>
		They see Torsel’s server, never your device or your account. The server also searches the Ciqual
		food table, which it holds itself. “Open in Maps” on a row opens Google Maps in your browser
		with the row’s place name or title and its address: they go from your device to Google, and only
		when you tap it.
	</p>
</LegalSection>

<LegalSection title="Email and Google">
	<p>
		Sign-in links and codes, and invitations to a shared table, are sent through Brevo, which
		receives the address they go to and the message.
	</p>
	<p>
		If you choose to sign in with Google, Google tells Torsel your email address and that it is
		verified. Torsel never needs a Google account.
	</p>
</LegalSection>

<LegalSection title="MCP clients and the API">
	<p>
		A token you create in Settings lets the MCP client, or the program using the API, that you give
		it to read your data, or read and change it, as you chose. An app you connect by signing in to
		Torsel, such as Claude or ChatGPT, gets access only once you allow it on Torsel’s consent
		screen, which can limit it to reading. What a client does with the data is between you and
		whoever makes it. You can revoke a token or a connected app in Settings at any time.
	</p>
</LegalSection>

<LegalSection title="Connected services">
	<p>
		You can connect a search service of your choice, in Settings or by approving what the assistant
		or an MCP client proposes. When you type in a field that uses it, or when the assistant or an
		MCP client looks something up on it, Torsel’s server sends the words searched, and the key you
		gave for it if it has one, to that site’s address and nowhere else. Before you approve a
		proposal, the server has already tried it once, without any key, with a word the assistant
		chose. The key is stored encrypted, is never shown again, and is deleted when you delete your
		account, or once a connection you removed can no longer be brought back. What the site keeps is
		its own matter.
	</p>
</LegalSection>

<LegalSection title="Linked tables">
	<p>
		When you link a table to a web address, Torsel’s server fetches it for you, when you ask and on
		the schedule you choose. The site you link sees Torsel’s server, never your device. A key you
		give for that address is stored encrypted on the server and used for that address alone. It is
		never shown again, and it is deleted when you stop syncing the table or delete your account.
	</p>
</LegalSection>

<LegalSection title="Shared tables">
	<p>
		When you share a table with an email address, the account that proves it owns that address first
		sees your email address and the table's name. Once it accepts, it can see the table's fields,
		views, rows and images. It can change the rows if you allow it. The email that invites this
		person names you and the table. The Share dialog tells you whether this person has accepted or
		declined. The server keeps the invited address and that answer until you remove it from the
		table or delete your account. What this person copies elsewhere, or has their assistant or MCP
		client read, is out of your hands.
	</p>
	<p>
		Removing someone takes the table off their devices the next time they sync. When you delete a
		row of a table shared with you, its owner sees your email address beside it.
	</p>
</LegalSection>

<LegalSection title="Published views">
	<p>
		When you publish a view, anyone with its link can see it without an account, read only: the
		rows, fields and images the view shows, and nothing else from the table. The link can’t be
		guessed, and search engines are asked not to index it. You can stop publishing at any time, and
		the link then stops working.
	</p>
</LegalSection>

<LegalSection title="Cookies and tracking">
	<p>
		There is one cookie, <code class="font-mono text-sm">torsel_session</code>, set when you sign in
		and used to keep you signed in. Torsel has no ads and no third-party scripts.
	</p>
	<p>
		The website counts visits with Umami, which runs on the same server as Torsel and sets no
		cookie. It records the page, the site you came from, your browser, your type of device and your
		country, never your IP address. Inside the app, a page is recorded as the kind of screen, never
		with a table’s name.
	</p>
	<p>With an account, the app, on the web and on Android, also counts how it is used:</p>
	<ul class="list-disc pl-5">
		<li>each kind of screen opened;</li>
		<li>
			each row added: from the form, a new row’s sheet or the grid, the number of taps, the seconds
			before the first one and from it to Add;
		</li>
		<li>
			a row edited, deleted or undone within a minute of being added, and that deletion taken back;
		</li>
		<li>
			a form left with something typed or chosen and no row added, with the same taps and seconds;
		</li>
		<li>a list of choices or a calendar closed without picking;</li>
		<li>the assistant opened, the seconds it took to answer, or why it refused;</li>
		<li>a refused action: which kind, and for what kind of reason;</li>
		<li>an action that took more than a second: which kind, and how long;</li>
		<li>an error in Torsel’s own code: its type, and the file, line and column.</li>
	</ul>
	<p>
		Each one is sent with its time and its order, a random identifier made at each launch of the
		app, the kind of screen, web or Android, and the app’s version. Never a name, a value, a table’s
		title or what you type. With no connection, they wait on your device for up to a week.
	</p>
	<p>
		Torsel’s server sends them to Umami, and adds its own: an account created (by Google or email,
		from the web or the app), a table created and rows added, each with what did it (your devices,
		the assistant, an MCP client, the API or a linked address). All are tied to a random account
		identifier, never to your email or IP address.
	</p>
</LegalSection>

<LegalSection title="Hosting and logs">
	<p>
		The server runs at Hetzner in Finland, and Cloudflare carries the traffic to it. The reverse
		proxy writes no access logs. The app logs errors for diagnosis, and it counts failed sign-ins by
		IP address in memory to slow down password guessing.
	</p>
</LegalSection>

<LegalSection title="Your rights">
	<p>
		You can ask to access, correct, delete or receive your data, or object to how it is used.
		Settings exports everything on your device as JSON. To delete your account and the server's copy
		of your data, write to <a class={link} href="mailto:{CONTACT}">{CONTACT}</a>.
	</p>
	<p>
		Personal data is processed to provide the service you asked for. You can also complain to the
		<a class={link} href="https://www.cnil.fr/en">CNIL</a>, the French data protection authority.
	</p>
</LegalSection>
