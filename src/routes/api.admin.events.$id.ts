import type { ActionFunctionArgs } from "react-router";
import { catalogItemAction } from "@/server/admin/catalog";
import { methodNotAllowed } from "@/server/http/api";

export const action = (args: ActionFunctionArgs) => catalogItemAction("events", args);
export const loader = () => methodNotAllowed();
