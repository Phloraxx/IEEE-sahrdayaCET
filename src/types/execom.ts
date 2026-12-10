/**
 * Shared DTO for execom directory members.
 *
 * Lives in `@/types`, not in the execom client component: server public
 * readers (`server/public/home.server.ts`, `server/public/execom.server.ts`)
 * and `components/Execom.tsx` consume it, and a server module importing a
 * type from a browser feature component inverts the layering every other
 * DTO in this codebase follows (see `server/admin/operations-types.ts`,
 * `server/registration/attendee-types.ts`).
 */
export interface ExecomMemberDoc {
  id: string;
  order: number;
  slNo: number;
  name: string;
  department: string;
  semester: string;
  position: string;
  section: string;
  sectionId: string;
  photoUrl?: string;
  linkedin?: string;
  instagram?: string;
  portfolio?: string;
}
