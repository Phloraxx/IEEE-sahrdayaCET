import { describe, expect, it } from "vitest";
import {
  parseEventPrivateDetails,
  parseEventSavePayload,
  parseExecomDelete,
  parseExecomSave,
} from "@/server/admin/boundary-schemas";
import { AppError } from "@/server/http/errors";

const validExecom = {
  name: "Asha Rao",
  position: "Chairperson",
  department: "CSE",
  batch: "2024",
  section: "A",
  sectionId: "sec-1",
  order: "3",
  linkedin: "https://linkedin.com/in/asha",
  instagram: "",
  portfolio: "",
  email: "asha@example.com",
  phone: "9999999999",
  society: "__none__",
  memberId: "",
};

describe("execom save boundary schema", () => {
  it("accepts a valid payload", () => {
    expect(parseExecomSave({ ...validExecom }).name).toBe("Asha Rao");
  });

  it("rejects a missing required field", () => {
    const { name: _name, ...rest } = validExecom;
    expect(() => parseExecomSave(rest)).toThrowError(AppError);
    try {
      parseExecomSave(rest);
    } catch (error) {
      expect(error).toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
    }
  });

  it("rejects a wrong-typed field", () => {
    expect(() => parseExecomSave({ ...validExecom, order: 3 })).toThrowError(AppError);
  });

  it("rejects an oversized field", () => {
    expect(() => parseExecomSave({ ...validExecom, name: "x".repeat(101) })).toThrowError(AppError);
  });

  it("rejects unknown fields (strict object)", () => {
    expect(() => parseExecomSave({ ...validExecom, role: "admin" })).toThrowError(AppError);
  });
});

describe("execom delete boundary schema", () => {
  it("accepts a valid member id", () => {
    expect(parseExecomDelete({ memberId: "m-1" }).memberId).toBe("m-1");
  });

  it("rejects a missing member id", () => {
    expect(() => parseExecomDelete({})).toThrowError(AppError);
  });

  it("rejects unknown fields", () => {
    expect(() => parseExecomDelete({ memberId: "m-1", force: true })).toThrowError(AppError);
  });
});

describe("event settings save boundary", () => {
  const validDetails = {
    whatsappGroupUrl: "https://chat.whatsapp.com/x",
    virtualJoinUrl: "https://meet.example.com/x",
    joinInstructions: "Join 5 minutes early.",
  };

  it("accepts valid private details", () => {
    expect(parseEventPrivateDetails({ ...validDetails }).joinInstructions).toBe(validDetails.joinInstructions);
  });

  it("rejects wrong-typed private details", () => {
    expect(() => parseEventPrivateDetails({ ...validDetails, joinInstructions: 42 })).toThrowError(AppError);
  });

  it("rejects oversized private details", () => {
    expect(() => parseEventPrivateDetails({ ...validDetails, joinInstructions: "x".repeat(4001) })).toThrowError(AppError);
  });

  it("rejects unknown private-detail fields (strict object)", () => {
    expect(() => parseEventPrivateDetails({ ...validDetails, adminNote: "x" })).toThrowError(AppError);
  });

  it("accepts an object event payload", () => {
    expect(parseEventSavePayload({ title: "Launch", coupons: [] }).title).toBe("Launch");
  });

  it("rejects a non-object event payload", () => {
    expect(() => parseEventSavePayload(["not", "an", "object"])).toThrowError(AppError);
    expect(() => parseEventSavePayload(null)).toThrowError(AppError);
    expect(() => parseEventSavePayload("title=Launch")).toThrowError(AppError);
  });

  it("rejects an oversized event payload", () => {
    expect(() => parseEventSavePayload({ blob: "x".repeat(300_000) })).toThrowError(AppError);
  });
});
