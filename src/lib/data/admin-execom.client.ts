import { getRecordsClient, type RecordModel } from "@/lib/records-client";
import { splitFormData, uploadFile } from "@/lib/data/upload.client";

export async function listAdminExecom() {
  const records = await getRecordsClient().records("execom").getFullList({
    sort: "order",
    expand: "society",
    fields: "id,name,position,department,batch,section,sectionId,order,photo,linkedin,instagram,portfolio,email,phone,society,user,term,roleCode,activeFrom,activeUntil,assignment,created,updated,expand.society.id,expand.society.name",
  });
  return {
    members: records.map((record) => ({
      id: record.id,
      name: String(record.name || ""),
      position: String(record.position || ""),
      department: String(record.department || ""),
      batch: String(record.batch || ""),
      section: String(record.section || ""),
      sectionId: String(record.sectionId || ""),
      order: Number(record.sortOrder) || 0,
      photo: String(record.photo || ""),
      linkedin: String(record.linkedin || ""),
      instagram: String(record.instagram || ""),
      portfolio: String(record.portfolio || ""),
      email: String(record.email || ""),
      phone: String(record.phone || ""),
      society: String(record.societyId || ""),
      user: String(record.userId || ""),
      term: String(record.term || ""),
      roleCode: String(record.roleCode || ""),
      activeFrom: String(record.activeFrom || ""),
      activeUntil: String(record.activeUntil || ""),
      assignment: String(record.assignmentId || ""),
      created: String(record.createdAt || ""),
      updated: String(record.updatedAt || ""),
      expand: record.expand?.society
        ? { society: { id: record.expand.society.id, name: String(record.expand.society.name || "") } }
        : undefined,
    })),
    total: records.length,
    page: 1,
    perPage: records.length,
    hasMore: false,
  };
}

export async function getAdminExecomMember(id: string) {
  const member = await getRecordsClient().records("execom").getOne(id, {
    expand: "society",
    fields: "id,name,position,department,batch,section,sectionId,order,photo,linkedin,instagram,portfolio,email,phone,society,user,term,roleCode,activeFrom,activeUntil,assignment,created,updated",
  });
  return { member };
}

export async function saveAdminExecomMember(id: string | undefined, body: FormData) {
  const client = getRecordsClient();
  const { payload, files } = splitFormData(body);
  const member = id
    ? await client.send<RecordModel>(`/api/admin/execom/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: payload,
      })
    : await client.send<RecordModel>("/api/admin/execom", {
        method: "POST",
        body: payload,
      });
  for (const item of files) {
    await uploadFile("execom", String(member.id), item.field, item.file);
  }
  return { member };
}

export async function deleteAdminExecomMember(id: string) {
  await getRecordsClient().send(`/api/admin/execom/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
