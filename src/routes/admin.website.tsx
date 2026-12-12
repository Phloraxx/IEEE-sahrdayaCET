/**
 * `/admin/website` — the public identity of the branch.
 *
 * Societies (name, slug, biography, artwork, visibility, WhatsApp link) were
 * three routes and a client form that loaded a society, then uploaded files
 * through a second request. One workspace, one loader, one action that writes
 * the row and its artwork together.
 */
import { Link, useFetcher, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Building2, Eye, EyeOff, Pencil, Plus } from "lucide-react";

import { SearchField } from "@/components/admin/search-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buildFileUrl } from "@/lib/records";
import { adminMeta } from "@/lib/admin-meta";
import { AppError } from "@/server/http/errors";
import { canBranch, requireWorkspace, withAppErrors } from "@/server/admin/guard";
import { listSocieties } from "@/server/admin/directory";
import { createCatalogRecord, updateCatalogRecord } from "@/server/admin/catalog";
import { storeImageUpload } from "@/server/uploads/store";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import { useState } from "react";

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

export default function AdminWebsite() {
  const { societies, editingId, canEdit, canPublish, canCreate } = useLoaderData<typeof loader>();

  if (editingId) {
    const society = societies.find((candidate) => candidate.id === editingId);
    if (editingId !== "new" && !society) {
      return (
        <Card>
          <CardContent className="p-8 text-sm">
            That society no longer exists.{" "}
            <Link className="underline" to="/admin/website">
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
    if (!canEdit || (society && !society.editable)) {
      return (
        <Card>
          <CardContent className="p-8 text-sm text-muted-foreground">
            Society editing is not assigned to you.
          </CardContent>
        </Card>
      );
    }
    return <SocietyForm society={society} canPublish={canPublish} />;
  }

  return <SocietyDirectory societies={societies} canEdit={canEdit} canCreate={canCreate} />;
}

function SocietyDirectory({
  societies,
  canEdit,
  canCreate,
}: {
  societies: Society[];
  canEdit: boolean;
  canCreate: boolean;
}) {
  const [search, setSearch] = useState("");
  const filtered = search.trim()
    ? societies.filter((society) =>
        `${society.name} ${society.slug}`.toLowerCase().includes(search.trim().toLowerCase()),
      )
    : societies;

  return (
    <div className="space-y-5">
      <div className="title-line">
        <div>
          <h1>Societies</h1>
          <small>{societies.length} profiles · Hidden societies stay accessible by direct link.</small>
        </div>
        {canCreate && (
          <Link className="lead" to="/admin/website?society=new">
            <Plus />
            New society
          </Link>
        )}
      </div>
      <SearchField
        label="Search societies"
        placeholder="Search by name or slug…"
        value={search}
        onChange={setSearch}
      />

      <div className="directory-list divide-y divide-border">
        <div className="hidden grid-cols-[1.4fr_1fr_74px_64px_134px] gap-4 px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground md:grid">
          <span>Society</span>
          <span>Slug</span>
          <span>Officers</span>
          <span>Events</span>
          <span className="text-right">State</span>
        </div>
        {filtered.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">No societies match.</p>
        ) : (
          filtered.map((society) => (
            <div
              key={society.id}
              className="record grid gap-3 px-4 py-3 transition-colors hover:bg-muted/40 grid-cols-2 md:grid-cols-[1.4fr_1fr_74px_64px_134px] md:items-center md:gap-4"
            >
              <div className="col-span-full md:col-span-1 flex min-w-0 items-center gap-3">
                {society.logo ? (
                  <img
                    src={buildFileUrl("societies", society.id, society.logo)}
                    alt=""
                    className="h-8 w-8 shrink-0 rounded-md object-cover"
                  />
                ) : (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted">
                    <Building2 className="h-4 w-4 text-muted-foreground" />
                  </span>
                )}
                <div className="min-w-0">
                  {society.editable ? (
                    <Link
                      to={`/admin/website?society=${society.id}`}
                      className="truncate text-sm font-medium hover:underline"
                    >
                      {society.name}
                    </Link>
                  ) : (
                    <Link to={`/societies/${society.slug}`}>{society.name}</Link>
                  )}
                  <p className="truncate text-xs text-muted-foreground md:hidden">/{society.slug}</p>
                </div>
              </div>
              <div className="truncate font-mono text-xs text-muted-foreground">/{society.slug}</div>
              <div className="text-sm tabular-nums text-muted-foreground">
                {society.execomCount} <span className="md:hidden">officers</span>
              </div>
              <div className="text-sm tabular-nums text-muted-foreground">
                {society.eventCount} <span className="md:hidden">events</span>
              </div>
              <div className="col-span-full md:col-span-1 flex items-center md:justify-end gap-2">
                <Badge variant={society.isHidden ? "outline" : "secondary"}>
                  {society.isHidden ? "Hidden" : "Published"}
                </Badge>
                {canEdit && society.editable && (
                  <Link
                    to={`/admin/website?society=${society.id}`}
                    aria-label={`Edit ${society.name}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function SocietyForm({ society, canPublish }: { society?: Society; canPublish: boolean }) {
  const fetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();
  const pending = fetcher.state !== "idle";
  const [preview, setPreview] = useState<{ logo?: string; banner?: string }>({});

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Societies</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{society ? society.name : "New society"}</h1>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link to="/admin/website">Back to directory</Link>
        </Button>
      </div>

      <Card>
        <CardContent className="p-6">
          <fetcher.Form method="post" encType="multipart/form-data" className="society-editor grid gap-4">
            <input type="hidden" name="intent" value="society-save" />
            <input type="hidden" name="societyId" value={society?.id ?? ""} />

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="soc-name">Name *</Label>
                <Input id="soc-name" name="name" defaultValue={society?.name ?? ""} maxLength={120} required />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="soc-slug">Slug *</Label>
                <Input id="soc-slug" name="slug" defaultValue={society?.slug ?? ""} maxLength={80} required />
                <p className="text-xs text-muted-foreground">
                  The public address is /societies/&lt;slug&gt;. Changing it breaks existing links.
                </p>
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="soc-bio">Biography</Label>
              <textarea
                id="soc-bio"
                name="bio"
                defaultValue={society?.bio ?? ""}
                rows={6}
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
                {(preview.logo || society?.logo) && (
                  <img
                    src={preview.logo ?? buildFileUrl("societies", society!.id, society!.logo)}
                    alt=""
                    className="mt-2 h-12 w-12 rounded-md object-cover"
                  />
                )}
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
                    src={preview.banner ?? buildFileUrl("societies", society!.id, society!.banner)}
                    alt=""
                    className="mt-2 h-12 w-full rounded-md object-cover"
                  />
                )}
              </div>
            </div>

            {canPublish && society && (
              <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/25 px-3 py-2">
                <input
                  id="soc-hidden"
                  name="isHidden"
                  type="checkbox"
                  defaultChecked={society.isHidden}
                  className="h-4 w-4"
                />
                <Label htmlFor="soc-hidden">Hidden from the public directory</Label>
                {society.isHidden ? (
                  <EyeOff className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <Eye className="h-4 w-4 text-muted-foreground" />
                )}
              </div>
            )}

            {fetcher.data?.error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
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
                <Link to="/admin/website">Cancel</Link>
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : society ? "Save society" : "Create hidden society"}
              </Button>
            </div>
          </fetcher.Form>
        </CardContent>
      </Card>

      {society && canPublish && <VisibilityCommand society={society} />}
    </div>
  );
}

function VisibilityCommand({ society }: { society: Society }) {
  const fetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();
  const pending = fetcher.state !== "idle";
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 p-6">
        <div>
          <h2 className="text-sm font-semibold">
            {society.isHidden ? "Publish this society" : "Hide this society"}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {society.isHidden
              ? "Publishing adds it to the public directory and sitemap."
              : "Hiding removes it from the directory. The page stays reachable by direct link."}
          </p>
          {fetcher.data?.error && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {fetcher.data.error}
            </p>
          )}
        </div>
        <fetcher.Form method="post">
          <input type="hidden" name="intent" value="society-visibility" />
          <input type="hidden" name="societyId" value={society.id} />
          <input type="hidden" name="hidden" value={society.isHidden ? "false" : "true"} />
          <Button type="submit" variant={society.isHidden ? "default" : "outline"} disabled={pending}>
            {pending ? "Working…" : society.isHidden ? "Publish society" : "Hide society"}
          </Button>
        </fetcher.Form>
      </CardContent>
    </Card>
  );
}

export const meta = () => adminMeta("Societies");
