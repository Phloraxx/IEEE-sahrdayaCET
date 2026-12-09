import { describe, expect, it } from "vitest";
import { csvCell, csvDocument } from "@/lib/csv";

describe("CSV cells", () => {
  it("quotes separators, quotes and newlines so a row cannot shift", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("Doe, Jane")).toBe('"Doe, Jane"');
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
  });

  it("keeps a spreadsheet from evaluating a cell as a formula", () => {
    // Spreadsheet apps treat these as formulas; the leading quote makes them text.
    for (const dangerous of ["=1+1", "+SUM(A1)", "-2+3", "@user", "`cmd", "|p"]) {
      expect(csvCell(dangerous)).toBe(`'${dangerous}`);
    }
  });

  it("renders an empty cell for a missing value and CRLF between rows", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvDocument(["A", "B"], [["1", "2"], ["3", "4"]])).toBe("A,B\r\n1,2\r\n3,4\r\n");
  });
});
