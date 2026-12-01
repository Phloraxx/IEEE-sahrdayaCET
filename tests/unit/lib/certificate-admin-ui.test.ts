import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const route = read("src/routes/admin.events.$id.tsx");
const panel = read("src/features/admin/events/certificate-template-panel.tsx");
const editor = read("src/features/admin/events/certificate-template-editor.tsx");
const client = read("src/lib/data/certificate-templates.client.ts");
const issuancePanel = read("src/features/admin/events/certificate-issuance-panel.tsx");
const issuanceClient = read("src/lib/data/certificate-issuance.client.ts");

describe("certificate event-admin UI architecture", () => {


  it("uses the command surface instead of certificate collection CRUD", () => {
    expect(client).toContain("/api/certificate-templates/");
    expect(client).toContain("/api/events/");
    expect(client).not.toContain('collection("certificate_templates")');
    expect(client).not.toContain('collection("certificates")');
  });

  it("keeps the editor constrained to dynamic certificate fields", () => {
    const studio = `${editor}\n${panel}`;
    expect(editor).toContain("Participant name");
    expect(editor).toContain("Credential ID");
    expect(editor).toContain("Scannable verification");
    expect(editor).toContain("Credential ID is the primary printed identifier");
    expect(panel).toContain("Certificate artwork (PNG)");
    expect(panel).toContain("logos, signatures, certificate wording and decorative elements");
    expect(studio).not.toContain('id="cert-source-background"');
    expect(studio).not.toContain('id="cert-source-signatures"');
    expect(panel).toContain("Published artwork is read-only");
  });

  it("keeps template publication separate from reviewed recipient issuance", () => {
    expect(panel).toContain("Save draft");
    expect(panel).toContain("Publish");
    expect(panel).toContain("<CertificateIssuancePanel");
    expect(issuancePanel).toContain("Recipients → Review → Issue");
    expect(issuancePanel).toContain("I confirm these are the people who should receive this certificate, and I reviewed any name-fit warnings above.");
    expect(issuancePanel).toContain("No email has been sent yet.");
  });


  it("surfaces name-fit preflight during template and recipient review", () => {
    expect(panel).toContain("Name-fit review recommended");
    expect(issuancePanel).toContain("Name review");
    expect(issuancePanel).toContain("authoritative renderer still refuses clipping");
    expect(issuanceClient).toContain("renderWarnings");
  });

  it("uses certificate-scoped commands for recipient review and issue", () => {
    expect(issuanceClient).toContain("/certificates/candidates");
    expect(issuanceClient).toContain("/certificates/audience/preview");
    expect(issuanceClient).toContain("/certificates/issue");
    expect(issuanceClient).not.toContain('collection("registrations")');
    expect(issuancePanel).not.toContain("Send certificates");
  });
});
