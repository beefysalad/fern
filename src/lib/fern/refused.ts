/**
 * A change that was understood and turned down. The message is one plain sentence meant for the person, unlike other
 * errors, whose text may give away internals.
 */
export class RefusedError extends Error {}
