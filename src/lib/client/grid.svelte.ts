// The shell's buttons sit outside the grid they act on.
export const gridJump = $state({
	blankRow: 0,
	/** The button the column finder hangs from. */
	finder: null as HTMLElement | null
});

/** The table on screen whose grid says some of its columns another way. */
export const folding = $state({ table: null as string | null });
