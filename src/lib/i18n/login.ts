import { area } from './runtime.ts';

const en = {
	googleFailed: 'Google sign-in didn’t go through. Try again, or use your email.',
	googleClosed: 'This server doesn’t take new accounts, and this Google address has none.',
	emailCode: 'Email me a code',
	offline: 'Couldn’t sign in. Check your connection and try again.',
	wrongCode: 'That code is wrong or has expired.',
	title: 'Sign in · Torsel',
	google: 'Continue with Google',
	connectServer: 'Connect a server',
	serverIntro: 'Your account lives on a server. Enter its address to sign in.',
	signInOrUp: 'Sign in or create an account',
	server: (address: string) => `Server: ${address}`,
	change: 'Change',
	email: 'Email',
	emailExample: 'you@example.com',
	consent:
		'By continuing you accept the <terms>terms</terms> and the <privacy>privacy policy</privacy>.',
	yourCode: 'Your code',
	sentTo: (email: string) => `Sent to ${email}`,
	noEmailService:
		'This server has no email service set up, so the message went to its log. Find the code there, or ask whoever runs the server.',
	nothingCame: 'Nothing? Check your spam.',
	sendAgain: 'Send the code again',
	sentAgain: 'Sent again. Check your spam folder too.',
	noNewAccounts: 'This server doesn’t take new accounts.',
	signingIn: 'Signing you in…',
	linkExpired: 'This link has expired or was already used.',
	openHere: (email: string) => `${email} is signed in here`,
	stay: 'Stay',
	backToSignIn: 'Back to sign in'
};

const fr: typeof en = {
	googleFailed: 'La connexion Google n’a pas abouti. Réessaie, ou utilise ton email.',
	googleClosed: 'Ce serveur n’accepte pas de nouveaux comptes, et cette adresse Google n’en a pas.',
	emailCode: 'M’envoyer un code',
	offline: 'Connexion impossible. Vérifie ta connexion et réessaie.',
	wrongCode: 'Ce code est faux ou a expiré.',
	title: 'Connexion · Torsel',
	google: 'Continuer avec Google',
	connectServer: 'Connecter un serveur',
	serverIntro: 'Ton compte est sur un serveur. Saisis son adresse pour te connecter.',
	signInOrUp: 'Connecte-toi ou crée un compte',
	server: (address) => `Serveur : ${address}`,
	change: 'Changer',
	email: 'Email',
	emailExample: 'toi@exemple.fr',
	consent:
		'En continuant, tu acceptes les <terms>conditions</terms> et la <privacy>politique de confidentialité</privacy>.',
	yourCode: 'Ton code',
	sentTo: (email) => `Envoyé à ${email}`,
	noEmailService:
		'Ce serveur n’envoie pas d’emails : le message est dans son journal. Cherche le code là-bas, ou demande à qui gère le serveur.',
	nothingCame: 'Rien reçu ? Regarde dans tes spams.',
	sendAgain: 'Renvoyer le code',
	sentAgain: 'Renvoyé. Regarde aussi dans tes spams.',
	noNewAccounts: 'Ce serveur n’accepte pas de nouveaux comptes.',
	signingIn: 'Connexion en cours…',
	linkExpired: 'Ce lien a expiré ou a déjà servi.',
	openHere: (email) => `Le compte ${email} est ouvert ici`,
	stay: 'Rester sur ce compte',
	backToSignIn: 'Retour à la connexion'
};

export default { en, fr };

export const login = area({ en, fr });
