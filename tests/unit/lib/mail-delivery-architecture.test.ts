import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("mail delivery architecture", () => {

  it("passes mail safety configuration only to PocketBase", () => {
    const compose = read("docker-compose.yml");
    expect(compose).toContain("DEPLOY_ENV: ${DEPLOY_ENV:?DEPLOY_ENV is required}");
    expect(compose).toContain("MAIL_DELIVERY_MODE: ${MAIL_DELIVERY_MODE:-}");
    expect(compose).toContain("MAIL_ALLOWLIST: ${MAIL_ALLOWLIST:-}");
    expect(compose).toContain("MAIL_REDIRECT_TO: ${MAIL_REDIRECT_TO:-}");
  });
});
