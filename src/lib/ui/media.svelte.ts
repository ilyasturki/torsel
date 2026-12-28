import { MediaQuery } from 'svelte/reactivity';

/** Tailwind's `sm`: from here up a menu hangs from its button and a form is a centred dialog. */
export const wide = new MediaQuery('min-width: 40rem', true);

/** Tailwind's `lg`: from here up Entry's form sits beside what it logs. */
export const roomy = new MediaQuery('min-width: 64rem', true);

/** Tailwind's `xl`: from here up a table keeps readable columns with the assistant beside it; below, the assistant lies over it. */
export const spacious = new MediaQuery('min-width: 80rem', true);

export const touch = new MediaQuery('pointer: coarse', false);
