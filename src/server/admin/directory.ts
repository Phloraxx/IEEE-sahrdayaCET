/**
 * Administrative reads that the workspace routes own.
 *
 * Everything here is a plain `SELECT` or a delegation to the module that
 * already implements the rule. It replaces the browser's generic record client
 * for the admin surfaces: the route's loader asks this module, and the module
 * asks SQLite. No HTTP hop, no projection layer, no cache key.
 */
import { query } from "@/lib/db.server";

export interface SocietyOption {
  id: string;
  name: string;
  slug: string;
  isHidden: boolean;
}

/** Every society, hidden ones included — this is the administrative directory. */
export async function listSocietyOptions(): Promise<SocietyOption[]> {
  const result = await query<{ id: string; name: string; slug: string; is_hidden: number }>(
    `SELECT id, name, slug, is_hidden FROM societies ORDER BY name ASC`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    isHidden: row.is_hidden === 1,
  }));
}

export interface AdminSocietyRow extends SocietyOption {
  bio: string;
  logo: string;
  banner: string;
  whatsappLink: string;
  execomCount: number;
  eventCount: number;
  /** First recorded chair (society_chairs order), or "" when none is recorded. */
  ownerName: string;
}

/**
 * The society directory with the two counts an editor actually needs.
 *
 * One grouped query rather than a count per row; the previous admin page made a
 * request per society to fill the same two numbers.
 */
export async function listSocieties(): Promise<AdminSocietyRow[]> {
  const result = await query<{
    id: string; name: string; slug: string; bio: string | null; logo: string | null;
    banner: string | null; default_whatsapp_link: string | null; is_hidden: number;
    execom_count: number; event_count: number; owner_name: string | null;
  }>(
    `SELECT s.id, s.name, s.slug, s.bio, s.logo, s.banner, s.default_whatsapp_link, s.is_hidden,
            (SELECT count(*) FROM execom e WHERE e.society_id = s.id) AS execom_count,
            (SELECT count(*) FROM events v WHERE v.society_id = s.id AND v.is_deleted = 0) AS event_count,
            (SELECT COALESCE(u.display_name, u.name, '') FROM society_chairs c
               JOIN users u ON u.id = c.user_id WHERE c.society_id = s.id
              ORDER BY c.sort_order, u.name LIMIT 1) AS owner_name
       FROM societies s
      ORDER BY s.name ASC`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    isHidden: row.is_hidden === 1,
    bio: row.bio ?? "",
    logo: row.logo ?? "",
    banner: row.banner ?? "",
    whatsappLink: row.default_whatsapp_link ?? "",
    execomCount: row.execom_count,
    eventCount: row.event_count,
    ownerName: row.owner_name ?? "",
  }));
}

export interface AdminExecomRow {
  id: string;
  name: string;
  position: string;
  department: string;
  batch: string;
  section: string;
  sectionId: string;
  order: number;
  photo: string;
  linkedin: string;
  instagram: string;
  portfolio: string;
  email: string;
  phone: string;
  societyId: string;
  societyName: string;
  userId: string;
  term: string;
  roleCode: string;
  activeFrom: string;
  activeUntil: string;
}

/**
 * The committee directory with contact details.
 *
 * The public reader deliberately projects contact columns out; the
 * administrative one needs them, so it is a separate query rather than a flag
 * on the public one.
 */
export async function listExecom(): Promise<AdminExecomRow[]> {
  const result = await query<{
    id: string; name: string; position: string; department: string | null; batch: string | null;
    section: string | null; section_id: string | null; sort_order: number | null; photo: string | null;
    linkedin: string | null; instagram: string | null; portfolio: string | null; email: string | null;
    phone: string | null; society_id: string | null; society_name: string | null; user_id: string | null;
    term: string | null; role_code: string | null; active_from: string | null; active_until: string | null;
  }>(
    `SELECT e.id, e.name, e.position, e.department, e.batch, e.section, e.section_id, e.sort_order,
            e.photo, e.linkedin, e.instagram, e.portfolio, e.email, e.phone, e.society_id,
            s.name AS society_name, e.user_id, e.term, e.role_code, e.active_from, e.active_until
       FROM execom e
       LEFT JOIN societies s ON s.id = e.society_id
      ORDER BY e.sort_order ASC, e.name ASC`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    position: row.position,
    department: row.department ?? "",
    batch: row.batch ?? "",
    section: row.section ?? "",
    sectionId: row.section_id ?? "",
    order: row.sort_order ?? 0,
    photo: row.photo ?? "",
    linkedin: row.linkedin ?? "",
    instagram: row.instagram ?? "",
    portfolio: row.portfolio ?? "",
    email: row.email ?? "",
    phone: row.phone ?? "",
    societyId: row.society_id ?? "",
    societyName: row.society_name ?? "",
    userId: row.user_id ?? "",
    term: row.term ?? "",
    roleCode: row.role_code ?? "",
    activeFrom: row.active_from ?? "",
    activeUntil: row.active_until ?? "",
  }));
}
