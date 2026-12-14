import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("public chrome Radix architecture", () => {
  it("keeps the navbar and login modal off the Radix umbrella package", () => {
    const nav = read("src/components/Navbar.tsx");
    const login = read("src/components/LoginModal.tsx");
    // The shared Radix chunk (22,030 B gz measured) rode into nearly every
    // public page through the navbar dropdown, the mobile sheet and the
    // sign-in dialog. Native dialogs keep that behaviour without it;
    // admin surfaces keep Radix, already code-split behind auth routes.
    expect(nav).not.toContain('from "radix-ui"');
    expect(login).not.toContain("from 'radix-ui'");
    expect(nav).toContain('aria-haspopup="dialog"');
    expect(login).toContain("showModal");
    expect(nav).toContain("showModal");
    const infinia = read("src/components/InfiniaShowcase.tsx");
    expect(infinia).not.toContain('from "radix-ui"');
    expect(infinia).toContain("showModal");
  });
});
