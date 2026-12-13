/**
 * Shared projection helpers converting SQLite `events` rows into public
 * UI-safe event shapes.
 */

import { buildFileUrl } from "@/lib/records";
import { getEventAttendanceMode, type EventAttendanceMode } from "@/lib/event-presentation";
import { normalizeEligibleProgrammes, normalizeEligibleSemesters } from "@/lib/event-audience";
import { normalizeEventRequirements } from "@/lib/event-requirements";
import { parseJsonStringArray } from "@/lib/json";
import type { FormField } from "@/types";
import type { EventRow } from "./repo.server";

// Kept as a re-export because `events.server.ts` already imports it by this name.
export { parseJsonStringArray };

export function parseFormFields(value: string | null): FormField[] {
	if (!value) return [];
	try {
		const parsed: unknown = JSON.parse(value);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(
			(item): item is FormField => typeof item === "object" && item !== null && "id" in item,
		);
	} catch {
		return [];
	}
}

export interface BasePublicEventProjection {
	id: string;
	slug: string;
	title: string;
	description: string;
	date: string;
	endDate: string;
	timeTbc: boolean;
	venue: string;
	timezone: string;
	attendanceMode: EventAttendanceMode;
	locationAddress: string;
	price: number;
	isPaid: boolean;
	bannerUrl: string;
	registrationOpen: boolean;
	maxCapacity: number;
	registeredCount: number;
	waitlistEnabled: boolean;
	waitlistReservedCount: number;
	collectIeeeMember: boolean;
	ieeeMemberDiscountPercent: number;
	eligibleSemesters: string[];
	eligibleProgrammes: string[];
	requirements: string[];
	attendeeNote: string;
	refundPolicy?: string;
}

export function mapBasePublicEvent(row: EventRow): BasePublicEventProjection {
	const price = Number(row.price) || 0;
	const timezone = row.timezone || "Asia/Kolkata";
	const attendanceMode = getEventAttendanceMode({
		attendanceMode: row.attendance_mode ?? "",
		venue: row.venue ?? "",
	});

	return {
		id: row.id,
		slug: row.slug ?? "",
		title: row.title ?? "",
		description: row.description ?? "",
		date: row.date ?? "",
		endDate: row.end_date ?? "",
		timeTbc: row.time_tbc === 1,
		venue: row.venue ?? "",
		timezone,
		attendanceMode,
		locationAddress: row.location_address ?? "",
		price,
		isPaid: price > 0,
		bannerUrl: row.banner ? buildFileUrl("events", row.id, row.banner) : "",
		registrationOpen: row.registration_open === 1,
		maxCapacity: Number(row.max_capacity) || 0,
		registeredCount: Number(row.registered_count) || 0,
		waitlistEnabled: row.waitlist_enabled === 1,
		waitlistReservedCount: Number(row.waitlist_reserved_count) || 0,
		collectIeeeMember: row.collect_ieee_member === 1,
		ieeeMemberDiscountPercent: Number(row.ieee_member_discount_percent) || 0,
		eligibleSemesters: normalizeEligibleSemesters(parseJsonStringArray(row.eligible_semesters)),
		eligibleProgrammes: normalizeEligibleProgrammes(parseJsonStringArray(row.eligible_programmes)),
		requirements: normalizeEventRequirements(parseJsonStringArray(row.requirements)),
		attendeeNote: row.attendee_note ?? "",
		refundPolicy: price > 0 && row.allow_self_cancellation === 1 ? row.refund_policy?.trim() : undefined,
	};
}
