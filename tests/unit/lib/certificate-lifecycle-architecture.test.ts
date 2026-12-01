import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const delivery = readFileSync(resolve(process.cwd(), "src/features/admin/events/certificate-delivery-panel.tsx"), "utf8");
const dialog = readFileSync(resolve(process.cwd(), "src/features/admin/events/certificate-lifecycle-dialog.tsx"), "utf8");

describe("certificate lifecycle architecture", () => {




  it("exposes lifecycle controls only for active credentials and warns that replacement is not emailed", () => {
    expect(delivery).toContain('canRevoke && row.certificateStatus === "active"');
    expect(delivery).toContain('mode: "revoke"');
    expect(delivery).toContain('mode: "replace"');
    expect(dialog).toContain("is not emailed automatically");
    expect(dialog).toContain("It is not exposed on the public verification page");
  });
});
