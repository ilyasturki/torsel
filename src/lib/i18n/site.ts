import { area } from './runtime.ts';
import { SITE_HOST } from '../site/site.ts';

const en = {
	home: 'Torsel home',
	github: 'GitHub',
	llms: 'llms.txt',
	signIn: 'Sign in',
	start: 'Start now',
	open: 'Open Torsel',
	siteNav: 'Site',
	footerNav: 'Footer',
	licensed: 'MIT licensed.',
	privacy: 'Privacy',
	terms: 'Terms',
	otherLanguage: 'Français',
	pageTitle: 'Torsel, the app you’re missing, in one sentence',
	description:
		'Say what you want to keep track of: Torsel makes it an app of your own, with its photos, its sums and its charts.',
	cardAlt: 'Torsel. Five apps, each made from one sentence, on the door of a fridge.',
	headline: ['The app you’re missing,', 'in one sentence.'],
	tryIt: 'Try now',
	examples: 'What people ask for, and what Torsel makes of it',
	budget: {
		ask: 'my budget this month, and what’s left',
		result: 'A budget by category: €1,500 planned, €1,305 spent, €195 left.',
		note: 'december',
		noted: [
			['rent', '850', '780 + 58'],
			['groceries', '400', '214 + 96'],
			['going out', '150', '62 + 24'],
			['transport', '100', '71']
		],
		doubt: 'what’s left',
		name: 'Budget',
		columns: ['Category', 'Planned', 'Spent', 'Left'],
		rows: [
			['Rent', '€850', '€838', '€12'],
			['Groceries', '€400', '€310', '€90'],
			['Going out', '€150', '€86', '€64'],
			['Transport', '€100', '€71', '€29']
		],
		total: ['Total', '€1,500', '€1,305', '€195']
	},
	habits: {
		ask: 'my habits, to tick every day',
		result:
			'Seven days of habits, ticked: reading 86%, walking 100%, gym 43%, in bed by midnight 71%.',
		noted: ['read', 'walk', 'gym', 'bed'],
		doubt: 'and the gym',
		name: 'Habits',
		day: 'Day',
		columns: ['Read', 'Walk', 'Gym', 'Bed by midnight'],
		days: ['Mon 14', 'Tue 15', 'Wed 16', 'Thu 17', 'Fri 18', 'Sat 19', 'Sun 20'],
		checked: 'Ticked',
		shares: ['86%', '100%', '43%', '71%']
	},
	workouts: {
		ask: 'my workouts, with my records',
		result: 'The squat record week by week, from 60 to 80\u00a0kg.',
		note: 'squat',
		noted: ['Oct 21', 'Oct 28', 'Nov 4', 'Nov 11', 'Nov 18', 'Nov 25', 'Dec 2', 'Dec 9', 'Dec 16'],
		doubt: 'my best',
		name: 'Squat, record',
		best: '80\u00a0kg',
		gain: '+2.5\u00a0kg in a week'
	},
	search: {
		ask: 'my job search, and who to chase',
		result: 'Job applications grouped by state, with the day to chase each one.',
		note: 'job search',
		noted: [
			['Studio Fern', 'interview'],
			['Harbor Books', 'dec 10'],
			['Otter Press', 'dec 18'],
			['Marlow & Co', 'no']
		],
		doubt: 'who to chase',
		name: 'Job search',
		groups: [
			['Sent', '2'],
			['Interview', '1'],
			['Refused', '1']
		],
		rows: [
			['0', 'Harbor Books', 'Graphic designer', 'Chase on Dec 20'],
			['0', 'Otter Press', 'Graphic designer', 'Chase on Dec 28'],
			['1', 'Studio Fern', 'Product designer', ''],
			['2', 'Marlow & Co', 'Illustrator', '']
		]
	},
	desk: 'Choose an app',
	deskTabs: ['Renovation', 'Plants', 'Budget'],
	deskTitles: [
		'Torsel adds up what’s left to pay.',
		'Torsel knows who’s thirsty.',
		'Torsel draws where the money goes.'
	],
	deskAlts: [
		'Renovation: ten projects with their room, state, priority, quote, what is paid and what is left. Beside them, the assistant answers how much is left to pay, room by room.',
		'Plants: a photo card for each plant, and the assistant naming the ones to water.',
		'House budget: each month’s spending in bars, one colour per category.'
	],
	claudeTitle: ['Tell', ', it’s in Torsel.'],
	claudeAlt:
		'A conversation with Claude: four hotels in Portugal are given, Claude puts them in a Torsel table and answers eleven nights, €1,410',
	claudeAsk:
		'Our hotels in Portugal: Porto 3 nights €412, Coimbra 2 nights €186, Lisbon 4 nights €638, Évora 2 nights €174. Put them in Torsel.',
	claudeStep: 'Create a table',
	claudeAnswer: 'Your Portugal table is ready: 11 nights, €1,410.',
	claudeTable: [
		['Stop', 'Nights', 'Price'],
		['Porto', '3', '€412'],
		['Coimbra', '2', '€186'],
		['Lisbon', '4', '€638'],
		['Évora', '2', '€174']
	],
	claudeNow: 'now',
	claudeReply: 'Reply',
	claudeEffort: 'Medium',
	independent: 'Torsel is independent from Anthropic, which makes Claude.',
	pocket: {
		title: ['Noted, and back', 'in your pocket.'],
		alt: 'An expense of €48.20 in groceries, noted on a phone that comes out of a paper pocket',
		amount: 'Amount',
		category: 'Category',
		add: 'Add',
		today: 'Today',
		categories: ['Groceries', 'Out', 'Travel'],
		rows: [
			['Dec 23', 'Out'],
			['Dec 19', 'Groceries'],
			['Dec 18', 'Travel']
		],
		sleeve: 'pocket money'
	},
	endTitle: 'Yours is missing.',
	endAlt: 'On the fridge, five apps made with Torsel, and one sheet still blank',
	legal: 'Legal notice',
	legalDescription: `Who publishes and hosts ${SITE_HOST}, and how to reach them.`,
	privacyDescription:
		'What stays on your device when you use Torsel, what leaves it, and who receives it.',
	termsDescription: `The terms for using Torsel at ${SITE_HOST}, and who runs it.`,
	updated: 'Last updated',
	api: 'API',
	apiDescription: 'Read and change your Torsel tables from any script or service, with a token.',
	apiAuth: 'Send a token from Settings, or one from an OAuth sign-in, in this header:',
	apiNames: 'Bases, tables and fields go by name or by id. A refusal says what to change.',
	apiSpec: 'OpenAPI document',
	apiOperations: 'Operations',
	apiParameters: 'Parameters',
	apiBody: 'Body',
	apiAnswer: 'Answer',
	apiRequired: 'required',
	apiWrite: 'read and write token'
};

const fr: typeof en = {
	home: 'Accueil de Torsel',
	github: 'GitHub',
	llms: 'llms.txt',
	signIn: 'Se connecter',
	start: 'Commencer',
	open: 'Ouvrir Torsel',
	siteNav: 'Navigation du site',
	footerNav: 'Pied de page',
	licensed: 'Sous licence MIT.',
	privacy: 'Confidentialité',
	terms: 'Conditions',
	otherLanguage: 'English',
	pageTitle: 'Torsel, l’app qui te manque, en une phrase',
	description:
		'Dis ce que tu veux suivre\u00a0: Torsel en fait une app à toi, avec ses photos, ses calculs et ses graphiques.',
	cardAlt: 'Torsel. Cinq apps, nées chacune d’une phrase, sur la porte d’un frigo.',
	headline: ['L’app qui te manque,', 'en une phrase.'],
	tryIt: 'Essayer maintenant',
	examples: 'Ce qu’on demande, et ce que Torsel en fait',
	budget: {
		ask: 'mon budget du mois, et ce qu’il me reste',
		result:
			'Un budget par catégorie\u00a0: 1\u202f500\u00a0€ prévus, 1\u202f305\u00a0€ dépensés, il reste 195\u00a0€.',
		note: 'décembre',
		noted: [
			['logement', '850', '780 + 58'],
			['courses', '400', '214 + 96'],
			['sorties', '150', '62 + 24'],
			['transport', '100', '71']
		],
		doubt: 'il reste',
		name: 'Budget',
		columns: ['Catégorie', 'Prévu', 'Dépensé', 'Il reste'],
		rows: [
			['Logement', '850\u00a0€', '838\u00a0€', '12\u00a0€'],
			['Courses', '400\u00a0€', '310\u00a0€', '90\u00a0€'],
			['Sorties', '150\u00a0€', '86\u00a0€', '64\u00a0€'],
			['Transport', '100\u00a0€', '71\u00a0€', '29\u00a0€']
		],
		total: ['Somme', '1\u202f500\u00a0€', '1\u202f305\u00a0€', '195\u00a0€']
	},
	habits: {
		ask: 'mes habitudes, à cocher chaque jour',
		result:
			'Sept jours d’habitudes, cochés\u00a0: lire 86\u00a0%, marcher 100\u00a0%, sport 43\u00a0%, au lit avant minuit 71\u00a0%.',
		noted: ['lire', 'marche', 'sport', 'lit'],
		doubt: 'et le sport',
		name: 'Habitudes',
		day: 'Jour',
		columns: ['Lire', 'Marcher', 'Sport', 'Au lit avant minuit'],
		days: ['lun. 14', 'mar. 15', 'mer. 16', 'jeu. 17', 'ven. 18', 'sam. 19', 'dim. 20'],
		checked: 'Cochés',
		shares: ['86\u00a0%', '100\u00a0%', '43\u00a0%', '71\u00a0%']
	},
	workouts: {
		ask: 'mes séances, avec mes records',
		result: 'Le record au squat, semaine après semaine, de 60 à 80\u00a0kg.',
		note: 'squat',
		noted: ['21 oct', '28 oct', '4 nov', '11 nov', '18 nov', '25 nov', '2 déc', '9 déc', '16 déc'],
		doubt: 'mon record',
		name: 'Squat, record',
		best: '80\u00a0kg',
		gain: '+2,5\u00a0kg en une semaine'
	},
	search: {
		ask: 'mes candidatures, et qui relancer',
		result: 'Les candidatures rangées par état, avec le jour où relancer chacune.',
		note: 'candidatures',
		noted: [
			['Studio Pivert', 'entretien'],
			['Atelier Brume', '10 déc'],
			['Maison Tilleul', '18 déc'],
			['Éditions Sauge', 'non']
		],
		doubt: 'relancer qui',
		name: 'Candidatures',
		groups: [
			['Envoyée', '2'],
			['Entretien', '1'],
			['Refusée', '1']
		],
		rows: [
			['0', 'Atelier Brume', 'Graphiste', 'À relancer le 20 déc.'],
			['0', 'Maison Tilleul', 'Graphiste', 'À relancer le 28 déc.'],
			['1', 'Studio Pivert', 'Designer', ''],
			['2', 'Éditions Sauge', 'Illustration', '']
		]
	},
	desk: 'Choisis une app',
	deskTabs: ['Travaux', 'Plantes', 'Budget'],
	deskTitles: [
		'Torsel compte ce qu’il reste à payer.',
		'Torsel sait qui a soif.',
		'Torsel dessine où part l’argent.'
	],
	deskAlts: [
		'Travaux\u00a0: dix projets avec leur pièce, leur état, leur priorité, le devis, ce qui est réglé et le reste. À côté, l’assistant répond combien il reste à payer, pièce par pièce.',
		'Plantes\u00a0: une carte photo par plante, et l’assistant qui nomme celles à arroser.',
		'Budget maison\u00a0: les dépenses de chaque mois en barres, une couleur par catégorie.'
	],
	claudeTitle: ['Dis-le à', ', c’est dans Torsel.'],
	claudeAlt:
		'Une conversation avec Claude\u00a0: quatre hôtels au Portugal sont donnés, Claude les range dans une table de Torsel et répond onze nuits, 1\u202f410\u00a0€',
	claudeAsk:
		'Nos hôtels au Portugal\u00a0: Porto 3 nuits 412\u00a0€, Coimbra 2 nuits 186\u00a0€, Lisbonne 4 nuits 638\u00a0€, Évora 2 nuits 174\u00a0€. Mets-les dans Torsel.',
	claudeStep: 'Create a table',
	claudeAnswer: 'Ta table Portugal est prête\u00a0: 11 nuits, 1\u202f410\u00a0€.',
	claudeTable: [
		['Étape', 'Nuits', 'Prix'],
		['Porto', '3', '412\u00a0€'],
		['Coimbra', '2', '186\u00a0€'],
		['Lisbonne', '4', '638\u00a0€'],
		['Évora', '2', '174\u00a0€']
	],
	claudeNow: 'maintenant',
	claudeReply: 'Répondre',
	claudeEffort: 'Moyen',
	independent: 'Torsel est indépendant d’Anthropic, qui édite Claude.',
	pocket: {
		title: ['Noté, et retour', 'dans la poche.'],
		alt: 'Une dépense de 48,20\u00a0€ de courses, notée sur un téléphone qui sort d’une poche en papier',
		amount: 'Montant',
		category: 'Catégorie',
		add: 'Ajouter',
		today: 'Auj.',
		categories: ['Courses', 'Sorties', 'Trajet'],
		rows: [
			['23 déc.', 'Sorties'],
			['19 déc.', 'Courses'],
			['18 déc.', 'Trajet']
		],
		sleeve: 'argent de poche'
	},
	endTitle: 'Il manque la tienne.',
	endAlt: 'Sur le frigo, cinq apps faites avec Torsel, et une feuille encore blanche',
	legal: 'Mentions légales',
	legalDescription: `Qui édite et héberge ${SITE_HOST}, et comment les joindre.`,
	privacyDescription:
		'Ce qui reste sur ton appareil quand tu utilises Torsel, ce qui en sort et qui le reçoit.',
	termsDescription: `Les conditions d’utilisation de Torsel sur ${SITE_HOST} et qui l’édite.`,
	updated: 'Mis à jour le',
	api: 'API',
	apiDescription:
		'Lis et modifie tes tables Torsel depuis n’importe quel script ou service, avec un jeton.',
	apiAuth: 'Envoie un jeton créé dans les Réglages, ou obtenu par OAuth, dans cet en-tête :',
	apiNames:
		'Bases, tables et champs se désignent par leur nom ou leur id. Un refus dit quoi corriger.',
	apiSpec: 'Document OpenAPI',
	apiOperations: 'Opérations',
	apiParameters: 'Paramètres',
	apiBody: 'Corps',
	apiAnswer: 'Réponse',
	apiRequired: 'requis',
	apiWrite: 'jeton en lecture et écriture'
};

export default { en, fr };

export const site = area({ en, fr });
