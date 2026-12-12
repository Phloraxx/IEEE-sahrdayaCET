/**
 * `/admin/societies` — the public identity of the branch.
 *
 * Societies (name, slug, biography, artwork, visibility, WhatsApp link) were
 * three routes and a client form that loaded a society, then uploaded files
 * through a second request. One workspace, one loader, one action that writes
 * the row and its artwork together. The legacy `/admin/website` address
 * mounts this same module (see routes.ts), so existing links and form posts
 * to the old address keep working.
 *
 * The directory is identity-first: contained logo (or a name-derived
 * initials tile when the file is missing), name, slug once in mono, owner,
 * and an inline visibility switch. Editing happens in the inspector beside
 * the list on wide screens and in a bottom sheet on narrow ones, driven by
 * the `?society=` URL state so list position and filters survive a round trip.
 */
import { Link, useFetcher, useLoaderData, useNavigate } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { ChevronRight, Eye, EyeOff, Plus, X } from "lucide-react";

import { SearchField } from "@/components/admin/search-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { adminMeta } from "@/lib/admin-meta";
import { AppError } from "@/server/http/errors";
import { canBranch, requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { listSocieties } from "@/server/admin/directory";
import { createCatalogRecord, updateCatalogRecord } from "@/server/admin/catalog";
import { storeImageUpload } from "@/server/uploads/store";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import { useEffect, useRef, useState } from "react";

export const loader = ({ request }: LoaderFunctionArgs) =>
  withAppErrors(async () => {
    const { workspace } = await requireWorkspace(request, "societies.view");
    const url = new URL(request.url);
    const societies = (await listSocieties()).filter((row) =>
      hasScopedWorkspaceCapability(workspace, "societies.view", { societyId: row.id }),
    );
    return {
      societies: societies.map((row) => ({
        ...row,
        editable: hasScopedWorkspaceCapability(workspace, "societies.edit", { societyId: row.id }),
      })),
      editingId: url.searchParams.get("society") ?? "",
      canEdit: workspace.capabilities.includes("societies.edit"),
      canPublish: canBranch(workspace, "societies.edit"),
      // Structural changes (visibility) stay with a branch-wide editor.
      canCreate: workspace.legacyRole === "admin",
    };
  });

export async function action({ request }: ActionFunctionArgs) {
  const { actor, workspace } = await requireWorkspace(request, "societies.edit");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const societyId = String(form.get("societyId") ?? "");

  const text = (name: string) => {
    const value = form.get(name);
    return value === null ? undefined : String(value);
  };

  try {
    if (intent === "society-save") {
      const payload: Record<string, unknown> = {
        name: text("name"),
        slug: text("slug"),
        bio: text("bio"),
        defaultWhatsappLink: text("defaultWhatsappLink"),
      };
      if (canBranch(workspace, "societies.edit")) {
        const isHidden = form.get("isHidden");
        if (isHidden !== null) payload.isHidden = isHidden === "on" || isHidden === "true";
      }

      // Artwork is bytes, never a path. A text value in a file field is refused
      // here rather than stored and later resolved by the file route.
      for (const field of ["logo", "banner"] as const) {
        const value = form.get(field);
        if (typeof value === "string" && value.trim()) {
          throw new Response(`The ${field} must be uploaded as an image file`, {
            status: 400,
            headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
          });
        }
      }

      const saved = societyId
        ? await updateCatalogRecord(actor, "societies", societyId, payload)
        : await createCatalogRecord(actor, "societies", { ...payload, slug: text("slug") || text("name") });

      const id = String(saved.id ?? societyId);
      for (const field of ["logo", "banner"] as const) {
        const file = form.get(field);
        if (file instanceof File && file.size > 0) {
          await storeImageUpload({ actor, collection: "societies", recordId: id, field, file });
        }
      }
      return {
        ok: true,
        message: societyId ? "Society saved" : "Society created hidden — publish it when ready",
        id,
      };
    }

    if (intent === "society-visibility") {
      if (!canBranch(workspace, "societies.edit")) {
        return { ok: false, error: "Only a branch-wide editor can change society visibility" };
      }
      await updateCatalogRecord(actor, "societies", societyId, { isHidden: form.get("hidden") === "true" });
      return { ok: true, message: form.get("hidden") === "true" ? "Society hidden" : "Society published" };
    }

    return { ok: false, error: `Unknown command: ${intent}` };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}

type Society = Awaited<ReturnType<typeof listSocieties>>[number] & { editable: boolean };

/** Admin-scoped artwork URL: works for hidden societies, unlike the public files route. */
function adminArtwork(id: string, field: "logo" | "banner", filename: string) {
  return `/api/admin/societies/${encodeURIComponent(id)}/${field}/${encodeURIComponent(filename)}`;
}

/**
 * Fallback initials from the slug (name-derived initials collide: Computer
 * Society, Communications Society and Circuits & Systems Society are all
 * "CS"). The leading "ieee" segment is branch boilerplate, not identity.
 */
function societyInitials(society: Pick<Society, "name" | "slug">) {
  const segments = society.slug.trim().toLowerCase().split("-").filter((s) => s && s !== "ieee");
  if (segments.length === 1) return segments[0]!.slice(0, 2).toUpperCase();
  if (segments.length > 1) return (segments[0]![0]! + segments[1]![0]!).toUpperCase();
  const words = society.name.trim().split(/\s+/).filter((w) => /^[A-Za-z]/.test(w));
  if (words.length === 0) return "?";
  if (words.length === 1) return (words[0]!.slice(0, 2) || "?").toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}

function SocietyTile({ society, small = false }: { society: Society; small?: boolean }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [society.id, society.logo]);
  if (society.logo && !broken) {
    return (
      <span className={`soc-tile${small ? " soc-tile-sm" : ""}`} aria-hidden="true">
        <img
          src={adminArtwork(society.id, "logo", society.logo)}
          alt=""
          className="soc-tile-img"
          onError={() => setBroken(true)}
        />
      </span>
    );
  }
  return (
    <span className={`soc-tile soc-tile-fallback${small ? " soc-tile-sm" : ""}`} aria-hidden="true">
      {societyInitials(society)}
    </span>
  );
}

export default function AdminWebsite() {
  const { societies, editingId, canEdit, canPublish, canCreate } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const wasEditing = useRef("");

  // Esc closes the inspector; focus returns to the row that opened it.
  useEffect(() => {
    if (editingId) wasEditing.current = editingId;
    else if (wasEditing.current) {
      const id = wasEditing.current;
      wasEditing.current = "";
      document.querySelector<HTMLElement>(`[data-society-row="${CSS.escape(id)}"]`)?.focus();
    }
  }, [editingId]);
  useEffect(() => {
    if (!editingId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") void navigate("/admin/societies");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingId, navigate]);

  const editing = societies.find((candidate) => candidate.id === editingId);
  if (editingId && editingId !== "new" && !editing) {
    return (
      <Card>
        <CardContent className="p-8 text-sm">
          That society no longer exists.{" "}
          <Link className="underline" to="/admin/societies">
            Back to the directory
          </Link>
        </CardContent>
      </Card>
    );
  }
  if (editingId === "new" && !canCreate) {
    return (
      <Card>
        <CardContent className="p-8">
          <h2 className="text-base font-semibold">Only a platform administrator can create a society</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            A new society is created hidden and published by a platform administrator. Your appointment lets you
            edit the societies assigned to you.
          </p>
        </CardContent>
      </Card>
    );
  }
  if (editingId && (!canEdit || (editing && !editing.editable))) {
    return (
      <Card>
        <CardContent className="p-8 text-sm text-muted-foreground">Society editing is not assigned to you.</CardContent>
      </Card>
    );
  }

  return (
    <div className="soc-layout">
      <SocietyDirectory
        societies={societies}
        canEdit={canEdit}
        canCreate={canCreate}
        canPublish={canPublish}
        editingId={editingId}
      />
      {editingId && <SocietyInspector society={editing} canPublish={canPublish} />}
    </div>
  );
}

function VisibilityToggle({ society }: { society: Society }) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const pending = fetcher.state !== "idle";
  const visible = !society.isHidden;
  return (
    <fetcher.Form method="post" className="soc-vis-form">
      <input type="hidden" name="intent" value="society-visibility" />
      <input type="hidden" name="societyId" value={society.id} />
      <input type="hidden" name="hidden" value={visible ? "true" : "false"} />
      <span className={`soc-vis-label${visible ? "" : " is-hidden"}`}>
        {visible ? <Eye size={14} /> : <EyeOff size={14} />}
        {visible ? "Public" : "Hidden"}
      </span>
      <button
        type="submit"
        role="switch"
        aria-checked={visible}
        disabled={pending}
        aria-label={`${visible ? "Hide" : "Publish"} ${society.name}`}
        className={`soc-switch${visible ? " is-on" : ""}`}
      >
        <span aria-hidden="true" />
      </button>
      {fetcher.data?.error && (
        <span role="alert" className="soc-vis-error">
          {fetcher.data.error}
        </span>
      )}
    </fetcher.Form>
  );
}

function SocietyDirectory({
  societies,
  canEdit,
  canCreate,
  canPublish,
  editingId,
}: {
  societies: Society[];
  canEdit: boolean;
  canCreate: boolean;
  canPublish: boolean;
  editingId: string;
}) {
  const [search, setSearch] = useState("");
  const filtered = search.trim()
    ? societies.filter((society) =>
        `${society.name} ${society.slug}`.toLowerCase().includes(search.trim().toLowerCase()),
      )
    : societies;

  return (
    <div className="soc-directory">
      <div className="title-line">
        <div>
          <h1>Societies</h1>
          <small>
            {societies.length} profiles · Hidden societies are not listed publicly and their public pages return
            404.
          </small>
        </div>
        <div className="soc-head-actions">
          <div className="soc-search">
            <SearchField label="Search societies" placeholder="Search by name or slug…" value={search} onChange={setSearch} />
          </div>
          {canCreate && (
            <Link className="lead" to="/admin/societies?society=new">
              <Plus />
              New society
            </Link>
          )}
        </div>
      </div>

      <div className="directory-list soc-list">
        {filtered.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">No societies match.</p>
        ) : (
          filtered.map((society) => {
            const selected = editingId === society.id;
            const open = canEdit && society.editable;
            return (
              <div key={society.id} className={`soc-row${selected ? " is-selected" : ""}`}>
                {open ? (
                  <Link
                    to={`/admin/societies?society=${society.id}`}
                    className="soc-main"
                    data-society-row={society.id}
                    aria-current={selected ? "true" : undefined}
                    aria-label={`Edit ${society.name}`}
                  >
                    <SocietyTile society={society} />
                    <span className="soc-id">
                      <span className="soc-name">{society.name}</span>
                      <small className="soc-slug">/societies/{society.slug}</small>
                    </span>
                    <span className="soc-owner">
                      {society.ownerName || "No chair recorded"}
                      <small>owner</small>
                    </span>
                    <span className="soc-counts" aria-label={`${society.execomCount} officers, ${society.eventCount} events`}>
                      <span>{society.execomCount} officers</span>
                      <span>{society.eventCount} events</span>
                    </span>
                    <ChevronRight className="soc-chev" aria-hidden="true" />
                  </Link>
                ) : (
                  <span className="soc-main" data-society-row={society.id}>
                    <SocietyTile society={society} />
                    <span className="soc-id">
                      <span className="soc-name">{society.name}</span>
                      <small className="soc-slug">/societies/{society.slug}</small>
                    </span>
                    <span className="soc-owner">
                      {society.ownerName || "No chair recorded"}
                      <small>owner</small>
                    </span>
                    <span className="soc-counts" aria-label={`${society.execomCount} officers, ${society.eventCount} events`}>
                      <span>{society.execomCount} officers</span>
                      <span>{society.eventCount} events</span>
                    </span>
                  </span>
                )}
                {canPublish && society.editable ? (
                  <VisibilityToggle society={society} />
                ) : (
                  <Badge variant={society.isHidden ? "outline" : "secondary"}>
                    {society.isHidden ? "Hidden" : "Public"}
                  </Badge>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function SocietyInspector({ society, canPublish }: { society?: Society; canPublish: boolean }) {
  const fetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();
  const pending = fetcher.state !== "idle";
  const [preview, setPreview] = useState<{ logo?: string; banner?: string }>({});
  const [hidden, setHidden] = useState(society?.isHidden ?? true);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => setHidden(society?.isHidden ?? true), [society?.id, society?.isHidden]);
  useEffect(() => {
    nameRef.current?.focus();
  }, [society?.id]);

  return (
    <aside className="soc-inspector" role="dialog" aria-modal="false" aria-labelledby="soc-inspector-title">
      <div className="soc-sheet-handle" aria-hidden="true" />
      <div className="soc-inspector-head">
        <div className="min-w-0">
          <h2 id="soc-inspector-title">{society ? society.name : "New society"}</h2>
          {society && <small className="soc-slug">/societies/{society.slug} · slug is locked</small>}
        </div>
        <Link className="soc-close" to="/admin/societies" aria-label="Close editor">
          <X size={18} />
        </Link>
      </div>

      <fetcher.Form method="post" encType="multipart/form-data" className="society-editor grid gap-4">
        <input type="hidden" name="intent" value="society-save" />
        <input type="hidden" name="societyId" value={society?.id ?? ""} />

        <div className="grid gap-1.5">
          <Label htmlFor="soc-name">Name *</Label>
          <Input id="soc-name" ref={nameRef} name="name" defaultValue={society?.name ?? ""} maxLength={120} required />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="soc-slug">Slug *</Label>
          <Input
            id="soc-slug"
            name="slug"
            defaultValue={society?.slug ?? ""}
            maxLength={80}
            required={!society}
            readOnly={Boolean(society)}
            aria-readonly={Boolean(society)}
          />
          <p className="text-xs text-muted-foreground">
            {society
              ? "The public address is /societies/<slug>. It is locked here because changing it breaks existing links."
              : "The public address will be /societies/<slug>."}
          </p>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="soc-bio">Biography</Label>
          <textarea
            id="soc-bio"
            name="bio"
            defaultValue={society?.bio ?? ""}
            rows={4}
            maxLength={8000}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="soc-whatsapp">Default WhatsApp link</Label>
          <Input
            id="soc-whatsapp"
            name="defaultWhatsappLink"
            defaultValue={society?.whatsappLink ?? ""}
            maxLength={500}
            placeholder="https://chat.whatsapp.com/…"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="soc-logo">Logo</Label>
            <Input
              id="soc-logo"
              name="logo"
              type="file"
              accept="image/*"
              onChange={(event) =>
                setPreview({
                  ...preview,
                  logo: event.target.files?.[0] ? URL.createObjectURL(event.target.files[0]) : undefined,
                })
              }
            />
            {(preview.logo || society?.logo) &&
              (preview.logo ? (
                <img src={preview.logo} alt="" className="mt-2 h-12 w-12 rounded-md object-contain" />
              ) : (
                <span className="mt-2 inline-block">
                  <SocietyTile society={society!} />
                </span>
              ))}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="soc-banner">Banner</Label>
            <Input
              id="soc-banner"
              name="banner"
              type="file"
              accept="image/*"
              onChange={(event) =>
                setPreview({
                  ...preview,
                  banner: event.target.files?.[0] ? URL.createObjectURL(event.target.files[0]) : undefined,
                })
              }
            />
            {(preview.banner || society?.banner) && (
              <img
                src={preview.banner ?? adminArtwork(society!.id, "banner", society!.banner)}
                alt=""
                className="mt-2 h-12 w-full rounded-md object-cover"
                onError={(event) => {
                  event.currentTarget.hidden = true;
                }}
              />
            )}
          </div>
        </div>

        {canPublish && (
          <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/25 px-3 py-2">
            <input
              id="soc-hidden"
              name="isHidden"
              type="checkbox"
              checked={hidden}
              onChange={(event) => setHidden(event.target.checked)}
              className="h-4 w-4"
            />
            <Label htmlFor="soc-hidden">Hidden from the public directory</Label>
            {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </div>
        )}

        {society && (
          <div className="soc-preview" aria-label="Public result preview">
            <h3>Public result — ieeesahrdaya.com/societies</h3>
            {hidden ? (
              <p className="soc-preview-note">
                Not listed publicly. The society does not appear in the public directory, and its public page
                returns 404 while it is hidden.
              </p>
            ) : (
              <>
                <div className="soc-preview-row">
                  <SocietyTile society={society} small />
                  <span className="min-w-0">
                    <b>{society.name}</b>
                    <small>ieeesahrdaya.com/societies/{society.slug}</small>
                  </span>
                  <Badge variant="secondary">Listed</Badge>
                </div>
                <p className="soc-preview-note">This is what a visitor sees in the public directory.</p>
              </>
            )}
          </div>
        )}

        {fetcher.data?.error && (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {fetcher.data.error}
          </p>
        )}
        {fetcher.data?.ok && (
          <p className="rounded-md border border-success/30 bg-success/5 px-3 py-2 text-sm text-success">
            {fetcher.data.message}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" asChild>
            <Link to="/admin/societies">Cancel</Link>
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : society ? "Save society" : "Create hidden society"}
          </Button>
        </div>
      </fetcher.Form>
    </aside>
  );
}

export const meta = () => adminMeta("Societies");
