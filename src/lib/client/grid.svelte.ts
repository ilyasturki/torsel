// The shell's buttons sit outside the grid they act on.
export const gridJump = $state({
	blankRow: 0,
	/** What the search found, for the grid of that table to bring into sight. */
	reveal: null as { table: string; field: string; row?: string } | null
});

/** The table on screen whose grid says some of its columns another way. */
export const folding = $state({ table: null as string | null });
