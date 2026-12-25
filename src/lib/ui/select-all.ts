/** A number field is retyped far more than edited: its content is selected as soon as it takes focus. */
export function selectAll(node: HTMLInputElement): () => void {
	let fresh = false;
	let frame = 0;
	const keydown = (): void => cancelAnimationFrame(frame);
	const focus = (): void => {
		fresh = true;
		const held = node.value;
		// Android opens its copy bubble over a selection made during the tap.
		if (!matchMedia('(pointer: coarse)').matches) node.select();
		// iOS drops a selection made while the tap is still placing the caret.
		frame = requestAnimationFrame(() => {
			if (document.activeElement === node && node.value === held) node.select();
		});
	};
	const mouseup = (event: Event): void => {
		if (fresh) event.preventDefault();
		fresh = false;
	};
	node.addEventListener('focus', focus);
	node.addEventListener('mouseup', mouseup);
	node.addEventListener('keydown', keydown);
	return () => {
		node.removeEventListener('focus', focus);
		node.removeEventListener('mouseup', mouseup);
		node.removeEventListener('keydown', keydown);
	};
}
