/** Static first segments whose canonical spelling is lowercase. */
export declare const CANONICAL_FIRST_SEGMENTS: ReadonlySet<string>;

/**
 * The canonical spelling of `pathname`, or `null` when it is already
 * canonical or exempt (`/_/`, `/api/`, `/files/`, `/auth/`, file-looking
 * paths). See `canonical-path.mjs` for the full contract. The runtime is
 * plain ESM so `server.mjs` (no TypeScript) imports the same code.
 */
export declare function canonicalRedirectPath(pathname: string): string | null;
