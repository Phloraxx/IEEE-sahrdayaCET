import { describe, expect, it } from "vitest";

import {
  PROGRAMMES,
  SEMESTERS,
  normalizeProgramme,
  normalizeSemester,
  programmeLabel,
  semestersForYear,
  yearForSemester,
} from "@/lib/academic-options";

/**
 * The catalogue in `src/lib/academic-options.json` is the single source for the
 * programmes and semesters the registration form offers. These cases pin the
 * normalisation rules the API relies on when it accepts free-form values.
 */
describe("academic options", () => {
  it("publishes a non-empty programme and semester catalogue", () => {
    expect(PROGRAMMES.length).toBeGreaterThan(0);
    expect(SEMESTERS.map((item) => item.code)).toEqual(
      expect.arrayContaining(["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"]),
    );
  });

  const semesters: Array<[unknown, string]> = [
    ["S1", "S1"],
    ["s1", "S1"],
    ["semester 3", "S3"],
    ["  Sem 5 ", "S5"],
    ["9", ""],
    ["", ""],
    [null, ""],
  ];

  it.each(semesters)("normalises semester %s to %s", (input, expected) => {
    expect(normalizeSemester(input)).toBe(expected);
  });

  it("maps semesters onto study years", () => {
    expect(yearForSemester("S1")).toBe(1);
    expect(yearForSemester("S2")).toBe(1);
    expect(yearForSemester("S3")).toBe(2);
    expect(yearForSemester("S8")).toBe(4);
    expect(yearForSemester("nope")).toBeNull();
    expect(semestersForYear(1)).toEqual(["S1", "S2"]);
    expect(semestersForYear(4)).toEqual(["S7", "S8"]);
  });

  it("normalises programmes and falls back to an empty code", () => {
    const first = PROGRAMMES[0]!;
    expect(normalizeProgramme(first.code.toLowerCase())).toBe(first.code);
    expect(normalizeProgramme("")).toBe("");
    expect(normalizeProgramme("not-a-programme")).toBe("");
  });

  it("labels a known programme and refuses unknown text", () => {
    const first = PROGRAMMES[0]!;
    expect(programmeLabel(first.code)).toBe(first.label);
    expect(programmeLabel("anything else")).toBe("");
  });
});
