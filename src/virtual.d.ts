declare module 'virtual:image-worker' {
	const source: string;
	export default source;
}

declare module 'virtual:image-codecs' {
	export const avifDecoder: Buffer<ArrayBuffer>;
	export const jpegDecoder: Buffer<ArrayBuffer>;
	export const jpegEncoder: Buffer<ArrayBuffer>;
	export const png: Buffer<ArrayBuffer>;
	export const resize: Buffer<ArrayBuffer>;
	export const webpDecoder: Buffer<ArrayBuffer>;
}
