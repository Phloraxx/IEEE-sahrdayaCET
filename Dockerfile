# syntax=docker/dockerfile:1.7
#
# Provenance args. CI's `web-image` job passes GIT_COMMIT and GIT_TREE; CD reads
# `GIT_TREE` back from build/build-info.json to prove the image it deploys was
# built from the tree CI tested. Declared in every stage where they are consumed
# so `docker build` with the args never fails for an undeclared ARG, and defaulted
# so a plain `docker compose build` on a laptop still works (no provenance baked).
# Bun 1.2.9's better-sqlite3 postinstall never returns under BuildKit on
# linux/arm64 (it completes with the legacy builder, and 1.4.x completes under
# BuildKit in ~25 s). Keep this pinned at a version that builds.
FROM oven/bun:1.4.5-alpine AS deps
WORKDIR /app
# better-sqlite3 13 ships its prebuilt binaries in the package (including
# `linuxmusl-arm64.node`), so no native toolchain is needed: with
# oven/bun:1.4.5-alpine a full install finishes in ~1.3 s and
# `require('better-sqlite3')` loads. The old python3/make/g++ toolchain was
# installed for a source build the package no longer performs. If a future
# dependency needs node-gyp the install fails here, loudly, rather than shipping
# a silent fallback.
COPY package.json bun.lock ./
# Keep the registry cache across builds: a lockfile change then costs an
# install, not a re-download. Requires BuildKit.
RUN --mount=type=cache,id=bun-cache,target=/root/.bun/install/cache,sharing=locked \
    bun install --frozen-lockfile

FROM deps AS build
COPY . .
# Build identity, baked in rather than read at runtime. The runtime image below
# has no `.git`, and a deploy host's checkout is not the build's checkout, so
# the only trustworthy source is what the caller hands this stage.
#   GIT_COMMIT  the commit being built (CI passes $GITHUB_SHA; see deploy-local.sh)
#   GIT_TREE    its git tree (CI resolves it; a merge commit keeps the tested tree)
#   GIT_BUILT_AT  ISO timestamp, for an operator reading /admin/data-health
#
# Two readers exist and both must be satisfied. The Vite build writes
# `build/build-info.json` from these environment variables, and
# `resolveBuildIdentity()` falls back to the baked `build/git-*` files when the
# runtime environment does not carry them. A plain `docker build .` with no args
# produces an image that reports `source` instead of a commit, and every consumer
# says so rather than guessing.
ARG GIT_COMMIT=""
ARG GIT_TREE=""
ARG GIT_BUILT_AT=""
ENV GIT_COMMIT=$GIT_COMMIT \
    GIT_TREE=$GIT_TREE \
    GIT_BUILT_AT=$GIT_BUILT_AT
RUN bun run build \
    && printf '%s\n' "$GIT_COMMIT" > build/git-commit \
    && printf '%s\n' "$GIT_TREE" > build/git-tree \
    && printf '%s\n' "$GIT_BUILT_AT" > build/git-built-at

FROM oven/bun:1.4.5-alpine AS prod-deps
WORKDIR /app
COPY package.json bun.lock ./
# The server never imports TypeScript, and the runtime is Linux/arm64-musl:
# the other prebuilt sqlite/sharp binaries are dead weight in the image.
#
# The second prune removes packages only the browser bundle needs. The SSR
# build imports some of them, but `vite.config.ts` (`ssr.noExternal`) bundles
# them into build/server, so the server never resolves them at runtime. Keep
# this list in step with that config.
RUN --mount=type=cache,id=bun-cache,target=/root/.bun/install/cache,sharing=locked \
    bun install --frozen-lockfile --production \
    && rm -rf /app/node_modules/typescript /app/node_modules/@types \
       /app/node_modules/@fontsource /app/node_modules/@fontsource-variable \
       /app/node_modules/lucide-react /app/node_modules/framer-motion \
       /app/node_modules/motion-dom /app/node_modules/motion-utils \
       /app/node_modules/radix-ui /app/node_modules/@radix-ui \
       /app/node_modules/@floating-ui /app/node_modules/@tanstack \
       /app/node_modules/sonner /app/node_modules/tailwind-merge \
       /app/node_modules/clsx /app/node_modules/class-variance-authority \
       /app/node_modules/react-remove-scroll /app/node_modules/react-remove-scroll-bar \
       /app/node_modules/use-sidecar /app/node_modules/use-callback-ref \
       /app/node_modules/react-style-singleton /app/node_modules/aria-hidden \
    # Files no runtime path reads. Source maps are only consulted by
    # source-map-support beside the executing file (the server runs from
    # build/); type declarations are compile-time; better-sqlite3 ships C
    # sources for a prebuild it already contains; pdf-lib's `main` is cjs/, and
    # only the server imports it, so es/ and dist/ are dead. Do not touch
    # react-dom: its development files are load-bearing for Node's CJS
    # named-export detection.
    && find /app/node_modules -name '*.map' -type f -delete \
    && find /app/node_modules \( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \) -type f -delete \
    && rm -rf /app/node_modules/better-sqlite3/deps \
       /app/node_modules/better-sqlite3/src \
       /app/node_modules/better-sqlite3/binding.gyp \
       /app/node_modules/csstype \
       /app/node_modules/sharp/src \
       /app/node_modules/pdf-lib/dist \
       /app/node_modules/pdf-lib/es \
       /app/node_modules/pdf-lib/src \
       /app/node_modules/pdf-lib/ts3.4 \
       /app/node_modules/pdf-lib/yarn.lock \
    && if [ "$(uname -m)" = "aarch64" ]; then \
         rm -rf /app/node_modules/@img/sharp-linux-arm64 /app/node_modules/@img/sharp-libvips-linux-arm64; \
         find /app/node_modules/better-sqlite3/prebuilds -type f ! -name 'linuxmusl-arm64.node' -delete; \
       fi

FROM node:22-alpine AS runtime
# Certificates reference Noto Sans/Serif Regular only (see render.server.ts).
# The two TTFs and their OFL licence are committed under tests/fixtures/fonts,
# the same files the renderer test uses, so the image copies 1.3 MB instead of
# installing the `font-noto` metapackage (every script) and deleting all but two
# files at build time. fontconfig stays: sharp's pango text path initializes it
# even when `fontfile` names the TTF explicitly. License: OFL.txt ships
# alongside the fonts.
RUN apk add --no-cache fontconfig \
    && mkdir -p /usr/share/fonts/noto
COPY tests/fixtures/fonts/NotoSans-Regular.ttf tests/fixtures/fonts/NotoSerif-Regular.ttf tests/fixtures/fonts/OFL.txt /usr/share/fonts/noto/
RUN fc-cache -f >/dev/null
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
# db.server.ts reads sqlite/schema.sql at boot (schema ensure/migrate path).
COPY sqlite/ ./sqlite/
COPY package.json ./package.json
COPY server.mjs ./server.mjs
COPY src/server/jobs/backup-worker.mjs ./src/server/jobs/backup-worker.mjs
# server.mjs imports the shared canonical-path module at runtime; it is
# plain ESM precisely so this copy is the same code root.tsx is built with.
COPY src/lib/canonical-path.mjs ./src/lib/canonical-path.mjs
EXPOSE 3000
USER node
# Inspect a running deployment without opening its data:
#   docker exec <container> cat /app/build/git-commit
CMD ["node", "server.mjs"]
