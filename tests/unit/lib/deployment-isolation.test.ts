import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

const compose = read("docker-compose.yml");
const localCompose = read("docker-compose.local.yml");
const envExample = read(".env.example");
const healthzRoute = read("src/routes/healthz.ts");

/**
 * These are the deployment invariants that keep an accidental cross-environment
 * deploy from being possible. They are asserted from the files themselves
 * because they are configuration, not code paths.
 */
describe("deployment isolation", () => {
  it("runs exactly one runtime service", () => {
    const services = compose.split(/^services:$/m)[1]?.split(/^networks:$/m)[0] ?? "";
    const names = [...services.matchAll(/^ {2}([a-z][\w-]*):$/gm)].map((m) => m[1]);
    expect(names).toEqual(["web"]);
  });

  it("keeps the retired PocketBase runtime out of both stacks", () => {
    expect(compose).not.toMatch(/pocketbase/i);
    expect(localCompose).not.toMatch(/pocketbase/i);
    expect(envExample).not.toContain("PB_ENCRYPTION_KEY");
  });

  it("requires the per-environment routing values instead of defaulting them", () => {
    for (const key of ["ROUTER_KEY", "SITE_HOST", "SQLITE_DATA_DIR", "UPLOADS_HOST_DIR"]) {
      expect(compose).toContain(`${key}:?`);
      expect(envExample).toContain(`${key}=`);
    }
  });

  it("mounts the database and uploads from host paths, never a named volume", () => {
    expect(compose).toContain("${SQLITE_DATA_DIR:?");
    expect(compose).toContain("${UPLOADS_HOST_DIR:?");
    expect(compose).not.toMatch(/^volumes:/m);
  });

  it("documents a local OAuth redirect on the port the dev server actually uses", () => {
    expect(envExample).toContain("APP_URL=http://localhost:3000");
    expect(envExample).toContain("SESSION_COOKIE_NAME=__Host-ieee_session");
  });

  it("answers readiness with 503 when a check fails", () => {
    expect(healthzRoute).toContain("report.ready ? 200 : 503");
  });
});
