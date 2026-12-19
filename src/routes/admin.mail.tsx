import type { LoaderFunctionArgs } from "react-router";
import { records } from "@/server/admin/records";
import { adminMeta } from "@/lib/admin-meta";
export { default } from "./admin.database";
export const loader = ({ request }: LoaderFunctionArgs) =>
  records(request, "mail");
export const meta = () => adminMeta("Mail");
