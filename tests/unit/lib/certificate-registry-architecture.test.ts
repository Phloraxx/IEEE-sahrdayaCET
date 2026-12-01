import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const client = readFileSync(resolve(process.cwd(), "src/lib/data/certificate-registry.client.ts"), "utf8");
const page = readFileSync(resolve(process.cwd(), "src/routes/admin.certificates.tsx"), "utf8");
const sidebar = readFileSync(resolve(process.cwd(), "src/components/admin/admin-sidebar.tsx"), "utf8");
const routes = readFileSync(resolve(process.cwd(), "src/routes.ts"), "utf8");
const workspacePermissions = readFileSync(resolve(process.cwd(), "src/lib/workspace-permissions.ts"), "utf8");

describe("certificate registry architecture", () => {





  it("neutralizes spreadsheet-formula prefixes in CSV exports", () => {
    expect(client).toContain(String.raw`/^[\t ]*[=+\-@]/`);
    expect(client).toContain("? `'${text}` : text");
  });
});
