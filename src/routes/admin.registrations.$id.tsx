/**
 * `/admin/registrations/:id` — one attendee, in full.
 *
 * The loader reads the registration and its delivery state; the action is the
 * named command the drawer sends back. It was the last administrative surface
 * reading through the browser API, and it no longer does.
 */
import { useFetcher, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import {
  RegistrationDetail,
  type RegistrationNotificationState,
} from "@/features/admin/registrations/registration-detail";
import { adminMeta } from "@/lib/admin-meta";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import { AppError } from "@/server/http/errors";
import { requireWorkspace } from "@/server/admin/guard";
import { runRegistrationCommand } from "@/server/admin/operations";
import { eventHasSessions } from "@/server/attendance/service";
import { getRegistration } from "@/server/admin/service";
import { getRegistrationDelivery, resendRegistrationEmail } from "@/server/admin/notification-read";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { actor, workspace } = await requireWorkspace(request);
  const registrationId = params.id ?? "";

  let result;
  try {
    result = await getRegistration(actor, registrationId);
  } catch (error) {
    if (error instanceof AppError && [403, 404].includes(error.status))
      throw new Response("Registration not found", { status: 404 });
    throw error;
  }

  const registration = result.registration;
  const context = { eventId: registration.eventId, societyId: registration.eventSocietyId };
  const canViewFinance =
    hasScopedWorkspaceCapability(workspace, "finance.view", context) ||
    hasScopedWorkspaceCapability(workspace, "finance.manage", context);
  const canManage = hasScopedWorkspaceCapability(workspace, "registrations.manage", context);

  // Delivery state is only read for someone who may act on it.
  let notifications: RegistrationNotificationState | null = null;
  if (canManage) {
    try {
      notifications = await getRegistrationDelivery(actor, registrationId);
    } catch {
      notifications = null;
    }
  }

  return {
    registration,
    notifications,
    permissions: {
      viewFinance: canViewFinance,
      viewProfile: hasScopedWorkspaceCapability(workspace, "registrations.view", context),
      finance: hasScopedWorkspaceCapability(workspace, "finance.manage", context),
      checkIn:
        hasScopedWorkspaceCapability(workspace, "checkin.manage", context) &&
        !(await eventHasSessions(registration.eventId)),
      manage: canManage,
    },
  };
}

export async function action({ request, params }: ActionFunctionArgs) {
  const { actor } = await requireWorkspace(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const registrationId = params.id ?? "";

  try {
    if (intent === "resend") {
      const kind = String(form.get("kind") ?? "");
      if (kind !== "ticket" && kind !== "receipt") return { ok: false, error: "Invalid notification kind" };
      await resendRegistrationEmail(actor, registrationId, kind);
      return { ok: true, message: `Queued ${kind} email for registration ${registrationId}` };
    }
    await runRegistrationCommand(actor, registrationId, { action: intent });
    return { ok: true, message: `Registration ${registrationId} updated · ${intent.replaceAll("_", " ")}` };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}

export default function AdminRegistrationDetail() {
  const { registration, notifications, permissions } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<{ ok: boolean; message?: string; error?: string }>();

  const command = (action: string) => {
    const body = new FormData();
    body.set("intent", action);
    fetcher.submit(body, { method: "post" });
  };
  const resend = (kind: "ticket" | "receipt") => {
    const body = new FormData();
    body.set("intent", "resend");
    body.set("kind", kind);
    fetcher.submit(body, { method: "post" });
  };

  return (
    <>
      {fetcher.state === "idle" && fetcher.data?.ok && (
        <p role="status" className="text-success">
          {fetcher.data.message}
        </p>
      )}
      {fetcher.data?.error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {fetcher.data.error}
        </p>
      )}
      <RegistrationDetail
        registration={registration}
        notifications={notifications}
        permissions={permissions}
        pending={fetcher.state !== "idle"}
        onCommand={command}
        onResend={resend}
      />
    </>
  );
}

export const meta = () => adminMeta("Registration");
