#!/usr/bin/env node
/**
 * One measurement tool for the whole simplification programme.
 *
 * Counting rules (fixed for every before/after comparison in this repository):
 *   - runtime source = `src/**` TypeScript and TSX only.
 *   - tests, scripts, sqlite, config, docs and build output are counted
 *     separately and never folded into the runtime number.
 *   - "physical" is every line; "code" is non-blank, non-comment-only lines.
 *   - nothing is excluded for being ugly: a compressed one-liner counts as one.
 *
 * Usage:
 *   node scripts/audit/metrics.mjs            # human table
 *   node scripts/audit/metrics.mjs --json     # machine readable
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";

const root = process.cwd();

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "build" || entry.name === "test-results") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

/** Physical lines and code lines. Code = not blank, not a comment-only line. */
export function measureFile(path) {
  const source = readFileSync(path, "utf8");
  const lines = source.split("\n");
  let physical = lines.length;
  if (physical > 0 && lines[physical - 1] === "") physical -= 1;
  let code = 0;
  let inBlockComment = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (inBlockComment) {
      if (line.includes("*/")) inBlockComment = false;
      continue;
    }
    if (line === "") continue;
    if (line.startsWith("//")) continue;
    if (line.startsWith("/*")) {
      if (!line.includes("*/")) inBlockComment = true;
      continue;
    }
    if (line.startsWith("*")) continue; // jsdoc continuation
    code += 1;
  }
  return { physical, code };
}

function sourcesUnder(dir) {
  return walk(join(root, dir)).filter((file) => [".ts", ".tsx"].includes(extname(file)));
}

function sum(files) {
  let physical = 0;
  let code = 0;
  for (const file of files) {
    const m = measureFile(file);
    physical += m.physical;
    code += m.code;
  }
  return { files: files.length, physical, code };
}

function schemaFacts() {
  const sql = readFileSync(join(root, "sqlite/schema.sql"), "utf8");
  const tables = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z_]+)/g)].map((m) => m[1]);
  const columns = {};
  const blocks = sql.split(/CREATE TABLE IF NOT EXISTS\s+/).slice(1);
  for (const block of blocks) {
    const name = block.match(/^([a-z_]+)/)?.[1];
    if (!name) continue;
    const body = block.slice(block.indexOf("(") + 1, block.indexOf("\n);"));
    const count = body
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("--") && !/^(PRIMARY|UNIQUE|FOREIGN|CHECK|CONSTRAINT)\b/i.test(line)).length;
    columns[name] = count;
  }
  const triggers = [...sql.matchAll(/CREATE TRIGGER IF NOT EXISTS\s+([a-z_]+)/g)].map((m) => m[1]);
  const indexes = [...sql.matchAll(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS\s+([a-z_]+)/g)].map((m) => m[1]);
  return {
    tables,
    tableCount: tables.length,
    columns,
    columnCount: Object.values(columns).reduce((a, b) => a + b, 0),
    triggers,
    triggerCount: triggers.length,
    indexes,
    indexCount: indexes.length,
  };
}

function dependencies() {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  return {
    runtime: Object.keys(pkg.dependencies ?? {}),
    runtimeCount: Object.keys(pkg.dependencies ?? {}).length,
    devCount: Object.keys(pkg.devDependencies ?? {}).length,
  };
}

function routes() {
  const files = readdirSync(join(root, "src/routes")).filter((f) => /\.(ts|tsx)$/.test(f));
  const api = files.filter((f) => f.startsWith("api."));
  const admin = files.filter((f) => f.startsWith("admin"));
  return { routeModules: files.length, apiRouteModules: api.length, adminRouteModules: admin.length };
}

function clientDataModules() {
  const files = readdirSync(join(root, "src/lib/data")).filter((f) => f.endsWith(".client.ts"));
  let physical = 0;
  for (const file of files) physical += measureFile(join(root, "src/lib/data", file)).physical;
  return { count: files.length, physical, files };
}

function largestModules(limit = 15) {
  return sourcesUnder("src")
    .map((file) => ({ file: relative(root, file), ...measureFile(file) }))
    .sort((a, b) => b.physical - a.physical)
    .slice(0, limit);
}

function subsystem() {
  const groups = {
    "routes (html)": "src/routes",
    server: "src/server",
    lib: "src/lib",
    features: "src/features",
    components: "src/components",
    entry: "src",
  };
  const out = {};
  for (const [name, dir] of Object.entries(groups)) {
    if (name === "routes (html)") {
      const files = sourcesUnder(dir).filter((f) => !relative(root, f).includes("/routes/api."));
      out.routes = sum(files);
    } else if (name === "entry") {
      const files = sourcesUnder("src").filter((f) => relative(root, f).split("/").length === 2);
      out.entry = sum(files);
    } else {
      out[name] = sum(sourcesUnder(dir));
    }
  }
  const apiFiles = sourcesUnder("src/routes").filter((f) => f.includes("/routes/api."));
  out["routes (api)"] = sum(apiFiles);
  const clientFiles = sourcesUnder("src/lib/data");
  out["lib/data (browser clients)"] = sum(clientFiles);
  return out;
}

export function collect() {
  return {
    measuredAt: new Date().toISOString(),
    commit: tryGit("rev-parse HEAD"),
    branch: tryGit("rev-parse --abbrev-ref HEAD"),
    runtime: {
      src: sum(sourcesUnder("src")),
      routes: routes(),
      browserClients: clientDataModules(),
      subsystems: subsystem(),
      largest: largestModules(),
    },
    database: schemaFacts(),
    dependencies: dependencies(),
    tests: sum(sourcesUnder("tests")),
    scripts: sum(walk(join(root, "scripts")).filter((f) => [".mjs", ".ts", ".sh", ".cjs"].includes(extname(f)))),
    sqlite: sum(walk(join(root, "sqlite")).filter((f) => extname(f) === ".sql")),
  };
}

function tryGit(args) {
  try {
    return execSync(`git ${args}`, { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

import { execSync } from "node:child_process";

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = collect();
  if (process.argv.includes("--json")) {
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  } else {
    const rows = [
      ["runtime src", data.runtime.src],
      ...Object.entries(data.runtime.subsystems),
      ["tests", data.tests],
      ["scripts", data.scripts],
      ["sqlite", data.sqlite],
    ];
    for (const [name, value] of rows) {
      console.log(`${name.padEnd(26)} ${String(value.files).padStart(5)} files ${String(value.physical).padStart(6)} physical ${String(value.code).padStart(6)} code`);
    }
    console.log(`\nroutes ${data.runtime.routes.routeModules} · api ${data.runtime.routes.apiRouteModules} · admin ${data.runtime.routes.adminRouteModules}`);
    console.log(`browser data clients ${data.runtime.browserClients.count} (${data.runtime.browserClients.physical} physical)`);
    console.log(`tables ${data.database.tableCount} · columns ${data.database.columnCount} · triggers ${data.database.triggerCount} · indexes ${data.database.indexCount}`);
    console.log(`dependencies ${data.dependencies.runtimeCount} runtime / ${data.dependencies.devCount} dev`);
  }
}
