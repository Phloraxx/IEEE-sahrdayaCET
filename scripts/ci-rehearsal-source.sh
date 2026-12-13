#!/usr/bin/env bash
# Select a real, strictly older schema for a required PR rehearsal. The caller
# fetches the complete base history. Never stamp old versions onto current DDL.
set -euo pipefail
base="${1:?base ref required}"
expected="${2:?candidate version required}"
out="${3:?schema output path required}"
version_file=src/lib/db-migrate.server.ts
schema=sqlite/schema.sql
fail() { echo "::error::rehearsal source: $*" >&2; exit 1; }
version_at() {
  git show "$1:$version_file" | sed -nE 's/^export const SCHEMA_VERSION = ([0-9]+);$/\1/p'
}
source_ref=$(git rev-parse --verify "$base^{commit}")
version=$(version_at "$source_ref")
[[ $version =~ ^[1-9][0-9]*$ && $expected =~ ^[1-9][0-9]*$ ]] || fail 'invalid schema version'
(( version <= expected )) || fail 'candidate would downgrade the schema'
if (( version == expected )); then
  git diff --quiet "$source_ref" HEAD -- "$schema" || fail 'schema.sql changed without a version bump'
  # Walk only the base's first-parent version edits, not feature-branch history.
  # Take the DDL immediately before the bump, including intervening fixes.
  edits=$(git log --first-parent --format=%H -G'^export const SCHEMA_VERSION =' "$source_ref" -- "$version_file")
  for edit in $edits; do
    source_ref=$(git rev-parse --verify "$edit^1")
    version=$(version_at "$source_ref")
    [[ $version =~ ^[1-9][0-9]*$ ]] || fail 'unreadable historical schema version'
    (( version == expected )) || break
  done
  (( version + 1 == expected )) || fail 'no immediate predecessor in base history'
  if git diff --quiet "$source_ref" "$base" -- "$schema"; then
    fail 'historical schema matches current DDL'
  fi
fi
git show "$source_ref:$schema" > "$out"
grep -q 'CREATE TABLE' "$out" || fail 'missing schema tables'
echo "Rehearsing $source_ref (v$version) -> v$expected" >&2
printf '%s\n' "$version"
