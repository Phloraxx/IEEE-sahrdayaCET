import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("execom architecture invariants", () => {
  it("uses the same public roster for the homepage core committee", () => {
    const homepage = read("src/components/Execom.tsx");
    const homeReader = read("src/server/public/home.server.ts");
    expect(homeReader).toContain("fetchExecomData()");
    expect(homeReader).toContain('member.sectionId === "core"');
    expect(homepage).toContain("member.portfolio");
    expect(homepage).not.toContain("execomMembers");
  });

  it("keeps the public roster separate from society profile contacts", () => {
    const reader = read("src/server/public/repo.server.ts");
    const home = reader.slice(reader.indexOf("export const listExecom ="), reader.indexOf("/** Batch the visible"));
    expect(home).toContain("photo, linkedin, instagram, portfolio, sort_order");
    expect(home).not.toMatch(/email|phone/);
    const directory = reader.slice(reader.indexOf("export async function listSocietyTeams"));
    expect(directory).toContain("s.is_hidden = 0");
    for (const field of ["email", "phone"]) {
      expect(directory).toContain(`CASE WHEN s.id IS NOT NULL THEN e.${field} END`);
    }
  });
  it("keeps member-specific structured data off the directory route", () => {
    const route = read("src/routes/societies.tsx");
    expect(route).not.toContain("midhunPersonSchema");
    expect(route).not.toContain('"@type": "Person"');
  });
});
