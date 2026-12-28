import { updateRecord } from '../core/actions.ts';
import type { ImageRef, ImageType } from '../core/images.ts';
import {
	MAX_IMAGES,
	MAX_IMAGE_BYTES,
	MAX_IMAGE_PIXELS,
	imagesOf,
	imagesValue,
	isImageType
} from '../core/images.ts';
import { OTHER_OWNER } from '../core/protocol.ts';
import { UPLOAD_PART } from '../core/thread.ts';
import { images as words } from '../i18n/images.ts';
import { ApiError, OFFLINE, apiBase, request, requestBlob, sentence } from './api.ts';
import { refusedOffline } from './events.ts';
import { app } from './app.svelte.ts';
import { me } from './session.svelte.ts';
import type { LocalDb, Outgoing } from './local.ts';
import { keepImage, markOutbox, readImage, readOutbox, sent } from './local.ts';
import { applyWithUndo, showToast } from './toast.svelte.ts';

// Readable for a receipt, and a poster's long side twice over.
const LONG_SIDE = 2048;

// Object URLs kept alive at once; the oldest is revoked past this.
const KEPT_URLS = 300;

/** Bumped when bytes may have arrived: an image shown as missing asks again. */
export const imageStore = $state({ version: 0 });

/** Photos kept here that the server doesn't hold yet, and why the last one that failed did. */
export const outbox = $state({
	waiting: 0,
	problem: null as string | null,
	// The photo `problem` is about.
	failed: null as Outgoing | null
});

/** The cells of `base` that hold this image, and whether only deleted ones do. */
function holders({ base, ref }: Outgoing): {
	cells: { row: string; field: string; rest: ImageRef[] }[];
	deleted: boolean;
} {
	const cells: { row: string; field: string; rest: ImageRef[] }[] = [];
	let held = false;
	for (const rec of app.ws.baseRecords(base)) {
		if (rec.kind !== 'row') continue;
		for (const [field, value] of Object.entries(rec.data)) {
			const images = imagesOf(value);
			if (!images.some((image) => image.id === ref.id)) continue;
			held = true;
			if (
				app.ws.live(rec.id) !== undefined &&
				app.ws.table(rec.parent) !== undefined &&
				app.ws.field(field) !== undefined
			) {
				cells.push({ row: rec.id, field, rest: images.filter((image) => image.id !== ref.id) });
			}
		}
	}
	return { cells, deleted: held && cells.length === 0 };
}

/** No row shows it and it was given up, or refused and then deleted with its row. */
function setAside(item: Outgoing): boolean {
	if (!item.refused && !item.dropped) return false;
	const { cells, deleted } = holders(item);
	return cells.length === 0 && (item.dropped === true || deleted);
}

export async function countOutbox(): Promise<void> {
	const db = await app.store();
	if (db === undefined) return;
	outbox.waiting = (await db.getAll('outbox')).filter((item) => !setAside(item)).length;
}

/** Whether a photo of `base` would still be sent: one the server refused is not. */
export async function sendableImages(base: string): Promise<boolean> {
	const queued = (await (await app.store())?.getAll('outbox')) ?? [];
	return queued.some((item) => item.base === base && !item.refused && !item.dropped);
}

/** Gives up the photo the server refused: it leaves its cells, undoably, and the queue. */
export async function dropRefused(): Promise<void> {
	const item = outbox.failed;
	const db = await app.store();
	if (item === null || db === undefined) return;
	await markOutbox(db, $state.snapshot(item) as Outgoing, { dropped: true });
	const changes = holders(item).cells.flatMap(({ row, field, rest }) =>
		updateRecord(app.ws, row, { [field]: imagesValue(rest) })
	);
	if (changes.length > 0) applyWithUndo(changes, words.dropped);
	await flushOutbox();
}

export class ImageProblem extends Error {}

export async function sha256(blob: Blob): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const stem = (name: string): string => name.replace(/\.[^.]+$/u, '') || 'image';

function translucent(context: CanvasRenderingContext2D): boolean {
	const { data } = context.getImageData(0, 0, context.canvas.width, context.canvas.height);
	for (let at = 3; at < data.length; at += 4) {
		if (data[at] < 255) return true;
	}
	return false;
}

/** A file as stored: downscaled, its metadata (a phone's GPS among it) dropped by re-encoding; a GIF stays as is so it still moves. */
export async function prepareImage(file: File): Promise<{ ref: ImageRef; blob: Blob }> {
	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(file);
	} catch {
		throw new ImageProblem(words.unreadable);
	}
	const { width, height } = bitmap;
	const name = file.name.trim() === '' ? undefined : file.name.trim();

	if (file.type === 'image/gif' && width * height <= MAX_IMAGE_PIXELS) {
		bitmap.close();
		if (file.size > MAX_IMAGE_BYTES) {
			throw new ImageProblem(words.tooBig);
		}
		const ref: ImageRef = {
			id: await sha256(file),
			type: 'image/gif',
			w: width,
			h: height,
			size: file.size
		};
		return { ref: name === undefined ? ref : { ...ref, name }, blob: file };
	}

	const scale = Math.min(1, LONG_SIDE / Math.max(width, height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	const context = canvas.getContext('2d');
	context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();

	// PNG keeps transparency, which a JPEG paints black; an opaque image reads as well as a JPEG at a fraction of the bytes.
	const type: ImageType =
		file.type === 'image/png' ||
		(file.type !== 'image/jpeg' && context !== null && translucent(context))
			? 'image/png'
			: 'image/jpeg';
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
	if (blob === null) {
		throw new ImageProblem(words.unreadable);
	}
	if (blob.size > MAX_IMAGE_BYTES) {
		throw new ImageProblem(words.tooBig);
	}
	const ref: ImageRef = {
		id: await sha256(blob),
		type,
		w: canvas.width,
		h: canvas.height,
		size: blob.size
	};
	const extension = type === 'image/png' ? 'png' : 'jpg';
	return {
		ref: name === undefined ? ref : { ...ref, name: `${stem(name)}.${extension}` },
		blob: new Blob([blob], { type })
	};
}

async function local(): Promise<LocalDb> {
	const db = await app.store();
	if (db === undefined) {
		throw new ImageProblem(words.unreadable);
	}
	return db;
}

/** Each file as an image of `base`, kept here at once and queued for the server, up to a cell's room past the `held` it has; a file that can't be one is told and skipped. */
export async function addImages(base: string, files: File[], held: number): Promise<ImageRef[]> {
	const refs: ImageRef[] = [];
	for (const file of files) {
		if (held + refs.length >= MAX_IMAGES) {
			showToast(words.cellFull(MAX_IMAGES));
			break;
		}
		try {
			const db = await local();
			const { ref, blob } = await prepareImage(file);
			await keepImage(db, ref, blob, base);
			await countOutbox();
			remember(ref.id, blob);
			refs.push(ref);
		} catch (error) {
			if (!(error instanceof ImageProblem)) throw error;
			showToast(words.notKept(file.name || 'image', sentence(error.message)));
		}
	}
	return refs;
}

export function fetchesLinks(): boolean {
	return apiBase() !== null && me.account != null;
}

const AT_ONCE = 4;

/** Each distinct link fetched by the server into `base`, a few at a time; a failure maps to its message. */
export async function fetchLinks(
	base: string,
	links: string[]
): Promise<Map<string, ImageRef | string>> {
	const queue = [...new Set(links)];
	const out = new Map<string, ImageRef | string>();
	const one = async (link: string): Promise<ImageRef | string> => {
		for (;;) {
			try {
				const query = app.actor.user ? `?${new URLSearchParams({ owner: app.actor.user })}` : '';
				const answer = await request<{ ref: ImageRef }>(`/api/blobs/${base}/fetch${query}`, {
					method: 'POST',
					body: { url: link }
				});
				return answer.ref;
			} catch (error) {
				if (!(error instanceof ApiError)) throw error;
				refusedOffline('image', error);
				if (error.status !== 429) return sentence(error.message);
				await new Promise((settle) => setTimeout(settle, 5_000));
			}
		}
	};
	const worker = async (): Promise<void> => {
		for (let link = queue.shift(); link !== undefined; link = queue.shift()) {
			out.set(link, await one(link));
		}
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
	return out;
}

/** The images `fetched` holds for `links`, up to a cell's room past the `held` it has; a link that failed is told and skipped. */
export function linkedImages(
	links: string[],
	held: number,
	fetched: ReadonlyMap<string, ImageRef | string>
): ImageRef[] {
	const room = Math.max(0, MAX_IMAGES - held);
	if (links.length > room) {
		showToast(words.cellFull(MAX_IMAGES));
	}
	const refs: ImageRef[] = [];
	for (const link of links.slice(0, room)) {
		const got = fetched.get(link);
		if (typeof got === 'string' || got === undefined) {
			showToast(words.notKept(link, got ?? ''));
		} else if (!refs.some((ref) => ref.id === got.id)) {
			refs.push(got);
		}
	}
	return refs;
}

export async function addLinks(base: string, links: string[], held: number): Promise<ImageRef[]> {
	const wanted = links.slice(0, Math.max(0, MAX_IMAGES - held));
	return linkedImages(links, held, await fetchLinks(base, wanted));
}

const urls = new Map<string, string>();

function remember(id: string, blob: Blob): string {
	const known = urls.get(id);
	if (known !== undefined) {
		urls.delete(id);
		urls.set(id, known);
		return known;
	}
	const url = URL.createObjectURL(blob);
	urls.set(id, url);
	if (urls.size > KEPT_URLS) {
		const [oldest, stale] = urls.entries().next().value as [string, string];
		urls.delete(oldest);
		URL.revokeObjectURL(stale);
	}
	return url;
}

const asking = new Map<string, Promise<string | null>>();

let filePath = (base: string, id: string): string => `/api/blobs/${base}/${id}`;

/** A published view's page reads its images through its link, which serves only the ones it shows. */
export function imagesFromLink(token: string): void {
	filePath = (_base, id) => `/v/${token}/files/${id}`;
}

/** A URL showing the image, from this device or else the server; null while its bytes are nowhere to be had. */
export function imageUrl(base: string, ref: ImageRef): Promise<string | null> {
	const known = urls.get(ref.id);
	if (known !== undefined) {
		return Promise.resolve(known);
	}
	let pending = asking.get(ref.id);
	if (pending === undefined) {
		pending = fetchImage(base, ref).finally(() => asking.delete(ref.id));
		asking.set(ref.id, pending);
	}
	return pending;
}

async function fetchImage(base: string, ref: ImageRef): Promise<string | null> {
	const db = await app.store();
	const kept = db === undefined ? undefined : await readImage(db, ref.id);
	if (kept !== undefined) {
		return remember(ref.id, kept);
	}
	let blob: Blob;
	try {
		blob = await requestBlob(filePath(base, ref.id));
	} catch (error) {
		if (error instanceof ApiError) return null;
		throw error;
	}
	// The type is the ref's, never the response's: the bytes only ever show as an image.
	const typed = new Blob([blob], { type: isImageType(ref.type) ? ref.type : 'image/jpeg' });
	if (db !== undefined) {
		await keepImage(db, ref, typed).catch(() => undefined);
	}
	return remember(ref.id, typed);
}

// Refusals that sending again won't change: asked again only at the next load, or by hand.
const FINAL = new Set([400, 404, 413, 415, 422, 507]);

const refused = new Map<string, string>();

/** A refused image is sent again too. */
export function retryRefused(): void {
	refused.clear();
}

let flushing: Promise<void> | undefined;
let more = false;

/** Sends every image waiting here; one the server does not take stays queued. */
export function flushOutbox(): Promise<void> {
	more = true;
	// One run at a time: two would send the same image's parts over each other.
	flushing ??= (async () => {
		while (more) {
			more = false;
			await sendOutbox();
		}
	})().finally(() => (flushing = undefined));
	return flushing;
}

async function sendOutbox(): Promise<void> {
	const db = await app.store();
	if (db === undefined) return;
	let flushed = false;
	let problem: string | null = null;
	let failed: Outgoing | null = null;
	for (const item of await readOutbox(db)) {
		const aside = setAside(item);
		if (aside !== (item.aside ?? false)) await markOutbox(db, item, { aside });
		if (aside) continue;
		const { base, ref, blob } = item;
		const key = `${base}/${ref.id}`;
		const before = refused.get(key);
		if (before !== undefined) {
			problem = before;
			failed = { base, ref };
			continue;
		}
		try {
			for (let offset = 0; offset < blob.size; offset += UPLOAD_PART) {
				const bytes = new Uint8Array(await blob.slice(offset, offset + UPLOAD_PART).arrayBuffer());
				const query = new URLSearchParams({ size: String(blob.size), offset: String(offset) });
				if (app.actor.user) query.set('owner', app.actor.user);
				const answer = await request<{ ref?: ImageRef }>(`/api/blobs/${base}/${ref.id}?${query}`, {
					method: 'POST',
					bytes
				});
				if (answer.ref !== undefined) break;
			}
		} catch (error) {
			if (error instanceof ApiError && [OFFLINE, 401, OTHER_OWNER].includes(error.status)) {
				throw error;
			}
			// One image the server can't take waits without holding back the rest.
			const message = error instanceof Error ? sentence(error.message) : words.unreadable;
			const told = words.notSent(ref.name ?? 'image', message);
			if (error instanceof ApiError && FINAL.has(error.status)) {
				refused.set(key, told);
				await markOutbox(db, item, { refused: true });
				if (setAside({ ...item, refused: true })) {
					await markOutbox(db, item, { aside: true });
					continue;
				}
			} else if (item.refused) {
				await markOutbox(db, item, { refused: false });
			}
			problem = told;
			failed = { base, ref };
			continue;
		}
		await sent(db, base, ref.id);
		flushed = true;
	}
	outbox.problem = problem;
	outbox.failed = failed;
	await countOutbox();
	if (flushed) {
		imageStore.version += 1;
	}
}

/** After a sync: an image that was missing may be on the server now. */
export function retryMissing(): void {
	imageStore.version += 1;
}
