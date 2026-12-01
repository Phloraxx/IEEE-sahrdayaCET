import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const client = readFileSync(resolve(process.cwd(), "src/lib/data/certificate-registry.client.ts"), "utf8");

describe("certificate registry architecture", () => {





  it("neutralizes spreadsheet-formula prefixes in CSV exports", () => {
    expect(client).toContain(String.raw`/^[\t ]*[=+\-@]/`);
    expect(client).toContain("? `'${text}` : text");
  });
});
