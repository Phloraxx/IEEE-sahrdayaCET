/**
 * Shared loader for the ONE registration detail flow.
 *
 * Registrations queue, Finance exceptions/ledger, the event Attendees tab and
 * shell search all open the same detail. This helper mirrors the standalone
 * `/admin/registrations/:id` loader exactly: `getRegistration` enforces scope
 * (403/404 -> null here so inline surfaces simply omit the dialog), finance
 * projection and delivery reads are gated on scoped capabilities, and the
 * check-in permission is suppressed for session-mode events.
 */
import { getEdition, tracks } from "@/server/festival/edition.server";
import { query } from "@/lib/db.server";
import type { Actor } from "@/server/authz/capabilities";
import type { WorkspaceMe } from "@/lib/workspace-permissions";
import { hasScopedWorkspaceCapability } from "@/lib/workspace-permissions";
import { AppError } from "@/server/http/errors";
import { eventHasSessions } from "@/server/attendance/service";
import { getRegistration } from "@/server/admin/service";
import { getRegistrationDelivery } from "@/server/admin/notification-read";
import type { RegistrationNotificationState } from "@/features/admin/registrations/registration-detail";

export interface RegistrationDetailData {
  registration: Awaited<ReturnType<typeof getRegistration>>["registration"];
  notifications: RegistrationNotificationState | null;
  permissions: {
    viewFinance: boolean;
    viewProfile: boolean;
    finance: boolean;
    checkIn: boolean;
    sessionCheckIn: boolean;
    manage: boolean;
  };
}

/** Returns null when the registration is not accessible to this actor (404 semantics). */
export async function loadRegistrationDetail(
  actor: Actor,
  workspace: WorkspaceMe,
  registrationId: string,
): Promise<RegistrationDetailData | null> {
  if (!registrationId) return null;
  let registration;
  try {
    registration = (await getRegistration(actor, registrationId)).registration;
  } catch (error) {
    if (error instanceof AppError && [403, 404].includes(error.status))
      return null;
    throw error;
  }
  if (actor.role === "admin") {
    const edition = await getEdition(registration.eventId);
    const assigned = edition
      ? (
          await query<{ session_id: string }>(
            "SELECT session_id FROM festival_assignments WHERE registration_id=?",
            [registration.id],
          )
        ).rows[0]?.session_id
      : "";
    registration.editor = {
      festival: !!edition,
      assigned: assigned ?? "",
      workshops: edition
        ? (await tracks(edition.id))
            .filter((t) => t.released || t.session_id === assigned)
            .map((t) => ({
              id: t.session_id,
              title: t.title,
              full: t.used >= t.capacity,
            }))
        : [],
    };
  }
  const context = {
    eventId: registration.eventId,
    societyId: registration.eventSocietyId,
  };
  const canCheckIn = hasScopedWorkspaceCapability(
    workspace,
    "checkin.manage",
    context,
  );
  const sessionCheckIn =
    canCheckIn && (await eventHasSessions(registration.eventId));
  const canManage = hasScopedWorkspaceCapability(
    workspace,
    "registrations.manage",
    context,
  );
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
      viewFinance:
        hasScopedWorkspaceCapability(workspace, "finance.view", context) ||
        hasScopedWorkspaceCapability(workspace, "finance.manage", context),
      viewProfile: hasScopedWorkspaceCapability(
        workspace,
        "registrations.view",
        context,
      ),
      finance: hasScopedWorkspaceCapability(
        workspace,
        "finance.manage",
        context,
      ),
      checkIn: canCheckIn && !sessionCheckIn,
      sessionCheckIn,
      manage: canManage,
    },
  };
}
