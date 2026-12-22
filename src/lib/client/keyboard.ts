/** Once the keyboard has shrunk the page, brings the field being typed to its middle: clear of the keyboard and of a button stuck to the foot. */
export function keepFieldInView(): () => void {
	let height = innerHeight;
	const onresize = (): void => {
		const shrunk = innerHeight < height;
		height = innerHeight;
		const field = document.activeElement;
		if (!shrunk || !matchMedia('(pointer: coarse)').matches) return;
		if (field?.matches('input, textarea, [contenteditable="true"]')) {
			requestAnimationFrame(() => field.scrollIntoView({ block: 'center' }));
		}
	};
	addEventListener('resize', onresize);
	return () => removeEventListener('resize', onresize);
}
