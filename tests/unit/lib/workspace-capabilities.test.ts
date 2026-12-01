import { describe, expect, it } from "vitest";

import { ALL_CAPABILITIES, ROLE_CAPABILITIES } from "@/server/authz/capabilities";
import { WORKSPACE_CAPABILITIES } from "@/lib/workspace-permissions";

const CERTIFICATE_CAPABILITIES = [
  "certificates.view",
  "certificates.manage_templates",
  "certificates.issue",
  "certificates.send",
  "certificates.revoke",
] as const;

const roles = (role: string) => ROLE_CAPABILITIES[role] ?? [];

/**
 * Certificate authority is the most dangerous capability set in the product: it
 * issues, mails and revokes credentials in the branch's name. These cases pin
 * who may hold it.
 */
describe("workspace capabilities", () => {
  it("publishes the same certificate vocabulary to the browser and the server", () => {
    for (const capability of CERTIFICATE_CAPABILITIES) {
      expect(ALL_CAPABILITIES).toContain(capability);
      expect(WORKSPACE_CAPABILITIES).toContain(capability);
    }
  });

  it("grants the full certificate set to organisers and event leads", () => {
    for (const role of ["organizer", "event_lead"]) {
      for (const capability of CERTIFICATE_CAPABILITIES) {
        expect(roles(role)).toContain(capability);
      }
    }
  });

  it("grants scoped certificate authority to chairs and faculty", () => {
    for (const role of ["society_chair", "society_faculty"]) {
      for (const capability of CERTIFICATE_CAPABILITIES) {
        expect(roles(role)).toContain(capability);
      }
    }
  });

  it("keeps issue authority out of registration, check-in, content and finance", () => {
    for (const role of ["registration_staff", "checkin_staff", "content_editor", "finance"]) {
      expect(roles(role)).not.toContain("certificates.issue");
      expect(roles(role)).not.toContain("certificates.revoke");
    }
  });

  it("gives secretaries issue authority and Send as its own capability", () => {
    for (const role of ["branch_secretary", "branch_joint_secretary", "society_secretary"]) {
      expect(roles(role)).toContain("certificates.issue");
    }
    for (const role of ["registration_staff", "checkin_staff", "content_editor", "finance"]) {
      expect(roles(role)).not.toContain("certificates.send");
    }
  });

  it("keeps finance out of the attendee register", () => {
    for (const role of ["finance", "branch_treasurer", "society_treasurer", "event_finance"]) {
      expect(roles(role)).toContain("finance.view");
      expect(roles(role)).not.toContain("registrations.view");
    }
  });

  it("resolves historical role codes through the alias table", () => {
    expect(roles("event_registration")).toEqual(roles("registration_staff"));
    expect(roles("event_checkin")).toEqual(roles("checkin_staff"));
  });
});
