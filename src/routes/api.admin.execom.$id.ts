import type { ActionFunctionArgs } from "react-router";
import { catalogItemAction } from "@/server/admin/catalog";
import { methodNotAllowed } from "@/server/http/api";

export const action = (args: ActionFunctionArgs) => catalogItemAction("execom", args);
export const loader = () => methodNotAllowed();
