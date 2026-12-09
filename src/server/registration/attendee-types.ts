/**
 * Shapes the attendee pages render.
 *
 * Declared beside the server modules that produce them and imported with
 * `import type` by the components, so nothing here reaches the browser bundle
 * as code. They replaced the matching exports of the retired browser client.
 */
import type { EventAttendanceMode } from "@/lib/event-presentation";
import type { FormField } from "@/types";

export interface PublicRegistrationEvent {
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
  requirements: string[];
  attendeeNote: string;
  eligibleProgrammes: string[];
  formFields: FormField[];
}

export interface EventWaitlistState {
  id: string;
  status: "waiting" | "offered" | "expired" | string;
  position: number;
  joinedAt: string;
  offeredAt: string;
  offerExpiresAt: string;
}

export interface EventWaitlistResponse {
  enabled: boolean;
  registrationOpen: boolean;
  full: boolean;
  capacity: number;
  occupied: number;
  state: EventWaitlistState | null;
}

export interface EventJoinDetails {
  whatsappGroupUrl: string;
  virtualJoinUrl: string;
  joinInstructions: string;
  contactEmail: string;
  contactPhone: string;
}

export interface PricingPreview {
  baseFeePaise: number;
  ieeeDiscountPercent: number;
  ieeeDiscountPaise: number;
  couponDiscountPercent: number;
  couponDiscountPaise: number;
  appliedDiscountPaise: number;
  finalFeePaise: number;
  baseAmount: number;
  discountAmount: number;
  amount: number;
  discountSource: "none" | "ieee_member" | "coupon" | string;
  requestedCouponCode: string;
  appliedCouponCode: string;
  label: string;
}
