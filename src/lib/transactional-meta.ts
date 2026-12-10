/**
 * Shared noindex plumbing for capability-URL pages (payment, ticket).
 *
 * Both routes mount the same `meta` + `headers` pair — a title, a
 * `noindex, nofollow` robots meta, and the matching `X-Robots-Tag`
 * response header — differing only in the title. Keeping one
 * implementation means the header and the meta cannot drift apart on
 * one route while staying correct on the other, which is exactly the
 * class of bug the `transactional-noindex` test guards.
 *
 * Mirror of `adminMeta`'s convention at the route layer: each route
 * still exports its own `meta`/`headers` (React Router owns those
 * names), delegating here.
 */
export function transactionalMeta(title: string) {
	return [
		{ title },
		{ name: "robots", content: "noindex, nofollow" },
	];
}

export function transactionalHeaders({ parentHeaders }: { parentHeaders: Headers }) {
	const responseHeaders = new Headers(parentHeaders);
	responseHeaders.set("X-Robots-Tag", "noindex, nofollow");
	return responseHeaders;
}
