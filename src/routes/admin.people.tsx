import { editMember } from "@/server/admin/corrections.server";
import { useDelayedSearch } from "@/features/admin/use-delayed-search";
/**
 * `/admin/people` — the one place people are administered.
 *
 * Members (accounts, roles, membership evidence), the executive committee
 * directory, and workspace appointments were three separate pages, each loading
 * its own copy of the same facts through the browser API. They are three tabs of
 * one workspace now: one loader answers the tab that was asked for, and every
 * write is an intent on this route's action.
 */
import { NotAllowed } from "@/features/admin/people/shared";
import { MembersTab } from "@/features/admin/people/members-tab";
import { ExecomTab } from "@/features/admin/people/execom-tab";
import { AccessTab } from "@/features/admin/people/access-tab";
import { useLoaderData, useNavigation, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { useState } from "react";
import { Search } from "lucide-react";

import { SearchField } from "@/components/admin/search-field";
import { Button } from "@/components/ui/button";
import { adminMeta } from "@/lib/admin-meta";
import { AppError } from "@/server/http/errors";
import { requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { listAdminUsers, changeUserRole } from "@/server/admin/service";
import { setVerifiedMembership } from "@/server/registration/membership";
import {
  listAssignments,
  deactivateAssignment,
} from "@/server/workspace/service";
import { listExecom, listSocietyOptions } from "@/server/admin/directory";
import {
  createCatalogRecord,
  deleteCatalogRecord,
  updateCatalogRecord,
} from "@/server/admin/catalog";
import { storeImageUpload } from "@/server/uploads/store";
import {
  parseExecomDelete,
  parseExecomSave,
} from "@/server/admin/boundary-schemas";

const TABS = [
  { id: "members", label: "Members" },
  { id: "execom", label: "Executive committee" },
  { id: "access", label: "Access & roles" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function isTab(value: string | null): value is Tab {
  return TABS.some((tab) => tab.id === value);
}

export const loader = ({ request }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const { actor, workspace } = await requireWorkspace(request);
    const url = new URL(request.url);
    const requested = url.searchParams.get("tab");
    const tab: Tab = isTab(requested) ? requested : "members";
    const isAdmin = actor.role === "admin";
    const wide = workspace.branchCapabilities.includes("assignments.manage");
    const managed = workspace.assignments.filter(
      (a) =>
        a.scopeType === "society" &&
        a.capabilities.includes("assignments.manage"),
    );
    if (!wide && !managed.length) throw new Response(null, { status: 403 });

    if (tab === "members") {
      // The directory is administrator-only by policy, not by capability: an
      // admin capability must not widen a `self` collection.
      if (!isAdmin)
        return {
          tab,
          isAdmin,
          isPlatformAdmin: false,
          workspace: null,
          members: null,
          actorId: actor.id,
          committee: [],
        };
      const members = await listAdminUsers(actor, {
        q: url.searchParams.get("q") ?? undefined,
        role: url.searchParams.get("role") ?? undefined,
        page: Number(url.searchParams.get("page") ?? 1) || 1,
        perPage: 9,
      });
      // One identity: the committee entry (if any) for people on this page, so
      // the inspector can show account + committee together without a second tab.
      const pageIds = new Set(members.users.map((u) => u.id));
      const pageEmails = new Set(
        members.users.map((u) => u.email.toLowerCase()),
      );
      const committee = (await listExecom())
        .filter(
          (e) => pageIds.has(e.userId) || pageEmails.has(e.email.toLowerCase()),
        )
        .map((e) => ({
          id: e.id,
          name: e.name,
          position: e.position,
          societyName: e.societyName,
          term: e.term,
          email: e.email,
          userId: e.userId,
        }));
      return {
        tab,
        isAdmin,
        isPlatformAdmin: false,
        workspace: null,
        members,
        actorId: actor.id,
        committee,
      };
    }

    if (tab === "execom") {
      if (!isAdmin) throw new Response(null, { status: 403 });
      const [execom, societies] = await Promise.all([
        listExecom(),
        listSocietyOptions(),
      ]);
      // Duplicate-aware create: account matches for the "check first" step.
      const check = url.searchParams.get("check")?.trim() ?? "";
      const accountMatches =
        check.length >= 2
          ? (await listAdminUsers(actor, { q: check, perPage: 5 })).users
          : [];
      return {
        tab,
        isAdmin,
        isPlatformAdmin: false,
        workspace: null,
        execom,
        societies,
        accountMatches,
        check,
        editingId: url.searchParams.get("member") ?? "",
      };
    }

    // access
    const scopeType: "branch" | "society" =
      !wide || url.searchParams.get("scope") === "society"
        ? "society"
        : "branch";
    const scopeId =
      scopeType === "society"
        ? url.searchParams.get("society") || managed[0]?.societyId || ""
        : "";
    if (!wide && !managed.some((a) => a.societyId === scopeId))
      throw new Response(null, { status: 403 });
    const [societies, assignments] = await Promise.all([
      listSocietyOptions(),
      scopeType === "society" && !scopeId
        ? Promise.resolve({ assignments: [] })
        : listAssignments(actor, scopeType, scopeId).catch((error: unknown) => {
            // A society this caller cannot administer is not a fault; the panel
            // simply shows nothing and the create form stays closed for it.
            if (error instanceof AppError && error.status === 403)
              return { assignments: [] };
            throw error;
          }),
    ]);
    return {
      tab,
      isAdmin,
      isPlatformAdmin: workspace.legacyRole === "admin",
      workspace,
      actorId: actor.id,
      wide,
      societies: societies.filter(
        (s) => wide || managed.some((a) => a.societyId === s.id),
      ),
      assignments,
      scopeType,
      scopeId,
    };
  });

/** Every write on this workspace is a named command, never a row edit. */
export async function action({ request }: ActionFunctionArgs) {
  const { actor } = await requireWorkspace(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const tab = String(form.get("tab") ?? "members");

  try {
    switch (intent) {
      case "profile": {
        await editMember(actor,form);
        return {ok:true,message:"Member updated"};
      }
      case "role": {
        await changeUserRole(
          actor,
          String(form.get("userId") ?? ""),
          String(form.get("role") ?? ""),
        );
        return { ok: true, message: "Role updated" };
      }
      case "membership": {
        await setVerifiedMembership(actor, String(form.get("userId") ?? ""), {
          decision: String(form.get("decision") ?? ""),
          membershipId: String(form.get("membershipId") ?? ""),
          validThrough: String(form.get("validThrough") ?? ""),
          note: String(form.get("note") ?? ""),
        });
        return {
          ok: true,
          message:
            form.get("decision") === "revoke"
              ? "Membership verification revoked"
              : "Membership verified",
        };
      }
      case "assignment-deactivate": {
        await deactivateAssignment(
          actor,
          String(form.get("assignmentId") ?? ""),
        );
        return { ok: true, message: "Assignment removed" };
      }
      case "execom-save": {
        // The committee directory row. Workspace linkage fields ride along in
        // the form but the catalog does not write them: appointments are made
        // on the Access tab, never from a directory entry.
        const candidate: Record<string, unknown> = {};
        for (const field of [
          "name",
          "position",
          "department",
          "batch",
          "section",
          "sectionId",
          "order",
          "linkedin",
          "instagram",
          "portfolio",
          "email",
          "phone",
          "society",
          "memberId",
        ]) {
          const value = form.get(field);
          if (value !== null) candidate[field] = String(value);
        }
        const { memberId, ...fields } = parseExecomSave(candidate);
        const payload: Record<string, unknown> = {
          ...fields,
          society: fields.society === "__none__" ? "" : fields.society,
        };
        const saved = memberId
          ? await updateCatalogRecord(actor, "execom", memberId, payload)
          : await createCatalogRecord(actor, "execom", payload);
        const id = String(saved.id ?? memberId);
        const photo = form.get("photo");
        if (photo instanceof File && photo.size > 0) {
          await storeImageUpload({
            actor,
            collection: "execom",
            recordId: id,
            field: "photo",
            file: photo,
          });
        }
        return {
          ok: true,
          message: memberId
            ? "Committee member saved"
            : "Committee member added",
        };
      }
      case "execom-delete": {
        await deleteCatalogRecord(
          actor,
          "execom",
          parseExecomDelete({ memberId: String(form.get("memberId") ?? "") })
            .memberId,
        );
        return { ok: true, message: "Committee member removed" };
      }
      default:
        return { ok: false, error: `Unknown command: ${intent}`, tab };
    }
  } catch (error) {
    if (error instanceof AppError)
      return { ok: false, error: error.message, tab };
    throw error;
  }
}

export default function AdminPeople() {
  const data = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const [personSearch, setPersonSearch] = useState(
    searchParams.get("q") ?? searchParams.get("person") ?? "",
  );

  const setTab = (tab: Tab) =>
    setSearchParams(tab === "members" ? {} : { tab }, { replace: true });

  // One search for the one identity, whatever tab is open: administrators land
  // on the account directory, everyone else on Access (their only people view),
  // and the committee tab filters by the same term.
  const onPersonSearchChange = (value: string) => {
    setPersonSearch(value);
    // Live-drive the current tab's search (members q / execom q); on Access the
    // scoped account search runs on the Find button, as before.
    if (data.tab === "access") return;
    searchLater(value);
  };
  const searchLater = useDelayedSearch((value) => {
    const params = new URLSearchParams(searchParams);
    if (value.trim()) params.set("q", value.trim());
    else params.delete("q");
    params.delete("page");
    setSearchParams(params, { replace: true });
  });

  const submitPersonSearch = () => {
    const term = personSearch.trim();
    const params = new URLSearchParams();
    if (data.isAdmin && data.tab !== "access") {
      if (data.tab === "execom") params.set("tab", "execom");
      if (term) params.set("q", term);
    } else {
      params.set("tab", "access");
      if (term) params.set("person", term);
      // Preserve the access scope already chosen.
      if (searchParams.get("scope"))
        params.set("scope", searchParams.get("scope")!);
      if (searchParams.get("society"))
        params.set("society", searchParams.get("society")!);
    }
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">People</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.isAdmin
              ? data.tab === "members"
                ? "Changing a member’s role ends their active sessions."
                : data.tab === "access"
                  ? "Review existing appointments and remove outdated access."
                  : "These profiles appear on the public committee page."
              : "Manage appointments within your assignment."}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1">
          <SearchField
            label="Find a person"
            placeholder="Name or email"
            value={personSearch}
            onChange={onPersonSearchChange}
          />
        </div>
        <Button type="button" variant="outline" onClick={submitPersonSearch}>
          <Search className="h-4 w-4" /> Find person
        </Button>
      </div>

      <div className="tabs">
        {TABS.filter((t) => data.isAdmin || t.id === "access").map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setTab(tab.id)}
            aria-current={data.tab === tab.id ? "page" : undefined}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className={busy ? "opacity-60 transition-opacity" : undefined}>
        {data.tab === "members" &&
          (data.isAdmin ? (
            <MembersTab
              members={data.members}
              actorId={data.actorId}
              committee={data.committee}
            />
          ) : (
            <NotAllowed what="The account directory" />
          ))}
        {data.tab === "execom" && (
          <ExecomTab
            execom={data.execom}
            societies={data.societies}
            editingId={data.editingId}
            isAdmin={data.isAdmin}
            accountMatches={data.accountMatches}
            check={data.check}
          />
        )}
        {data.tab === "access" && (
          <AccessTab
            key={data.scopeType + data.scopeId}
            wide={data.wide}
            societies={data.societies}
            assignments={data.assignments.assignments}
            scopeType={data.scopeType}
            scopeId={data.scopeId}
            isPlatformAdmin={data.isPlatformAdmin}
          />
        )}
      </div>
    </div>
  );
}

export const meta = () => adminMeta("People");
