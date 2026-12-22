import { email as words } from '../i18n/email.ts';
import { locale } from '../i18n/runtime.ts';
import { brevoKey, emailSender } from './config.ts';

export type Delivery = 'sent' | 'logged' | 'failed';

export type Mail = {
	to: string;
	subject: string;
	text: string;
	html: string;
	link?: string;
	code?: string;
};

function escapeHtml(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

// tests/e2e/harness.ts reads the link and the code off this line.
function logged(mail: Mail, reason: string): Delivery {
	console.info(
		`[email] ${reason}: skipping "${mail.subject}" to ${mail.to}` +
			(mail.link === undefined ? '' : ` (link: ${mail.link})`) +
			(mail.code === undefined ? '' : ` (code: ${mail.code})`)
	);
	return 'logged';
}

export async function deliver(mail: Mail): Promise<Delivery> {
	const key = brevoKey();
	const sender = emailSender();

	if (key === undefined) {
		return logged(mail, 'BREVO_API_KEY not set');
	}
	if (sender === undefined) {
		return logged(mail, 'TORSEL_EMAIL_FROM not set');
	}

	try {
		const response = await fetch('https://api.brevo.com/v3/smtp/email', {
			method: 'POST',
			headers: { 'api-key': key, 'content-type': 'application/json' },
			body: JSON.stringify({
				sender,
				to: [{ email: mail.to }],
				subject: mail.subject,
				textContent: mail.text,
				htmlContent: mail.html
			}),
			signal: AbortSignal.timeout(15_000)
		});

		if (!response.ok) {
			console.error(`[email] "${mail.subject}" to ${mail.to}: Brevo said ${response.status}`);
			return 'failed';
		}

		return 'sent';
	} catch (error) {
		console.error(`[email] "${mail.subject}" to ${mail.to} failed:`, error);
		return 'failed';
	}
}

function frame(content: string): string {
	return `<!doctype html>
<html lang="${locale()}">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /></head>
<body style="margin: 0; padding: 32px 16px; background: #f6f6f8; color: #17181c; font: 15px/1.5 -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
<div style="max-width: 480px; margin: 0 auto; padding: 28px; background: #ffffff; border-radius: 3px;">
${content}
</div>
</body>
</html>`;
}

function paragraph(text: string): string {
	return `<p style="margin: 0 0 20px;">${escapeHtml(text)}</p>`;
}

function buttonTo(link: string, action: string): string {
	return `<p style="margin: 0 0 20px;"><a href="${escapeHtml(link)}" style="display: inline-block; padding: 10px 18px; background: #17181c; color: #ffffff; border-radius: 3px; font-weight: 600; text-decoration: none;">${action}</a></p>`;
}

function footnote(text: string): string {
	return `<p style="margin: 0; color: #62656d; font-size: 13px;">${escapeHtml(text)}</p>`;
}

export function signInMail(
	to: string,
	purpose: 'verify' | 'login',
	link: string | null,
	code: string
): Mail {
	const verify = purpose === 'verify';
	const subject = verify ? words.verifySubject : words.loginSubject;
	const shown = `${code.slice(0, 3)} ${code.slice(3)}`;
	const intro = verify ? words.verifyIntro : words.loginIntro;
	const action = verify ? words.verifyAction : words.loginAction;

	const button = link === null ? '' : buttonTo(link, action);

	return {
		to,
		subject,
		text: [intro, shown, ...(link === null ? [] : [words.orLink(link)]), words.ignore].join('\n\n'),
		html: frame(
			[
				paragraph(intro),
				`<p style="margin: 0 0 20px; font-size: 28px; font-weight: 600; letter-spacing: 0.12em;">${shown}</p>`,
				button,
				footnote(words.ignore)
			].join('\n')
		),
		...(link === null ? {} : { link }),
		code
	};
}

export function passwordNoticeMail(to: string, kind: 'set' | 'dropped'): Mail {
	const body = kind === 'set' ? words.passwordSet : words.passwordDropped;

	return {
		to,
		subject: words.passwordSubject,
		text: body,
		html: frame(paragraph(body))
	};
}

const MAX_NAME = 60;

/** A table's name fit for a mail to a stranger: null when it could pass for a link or an address. */
function mailable(name: string): string | null {
	const plain = name.replace(/[\p{C}\s]+/gu, ' ').trim();
	// As a mail client reads it: full-width letters and dots make links too.
	const read = plain.normalize('NFKC').replaceAll('\u3002', '.');
	if (plain === '' || /:\/\/|@|[\p{L}\p{N}]\.\p{L}|\d\.\d+\.\d/u.test(read)) return null;
	return plain.length > MAX_NAME ? `${plain.slice(0, MAX_NAME)}…` : plain;
}

export function shareMail(
	to: string,
	from: { owner: string; table: string; edits: boolean },
	link: string | null
): Mail {
	const table = mailable(from.table);
	const intro = words.shareIntro(from.owner, table, from.edits);
	const account = words.shareAccount(to);

	return {
		to,
		subject: words.shareSubject(from.owner, table),
		text: [
			intro,
			...(link === null ? [] : [words.shareLink(link)]),
			account,
			words.shareIgnore
		].join('\n\n'),
		html: frame(
			[
				paragraph(intro),
				link === null ? '' : buttonTo(link, words.shareAction),
				paragraph(account),
				footnote(words.shareIgnore)
			].join('\n')
		),
		...(link === null ? {} : { link })
	};
}
