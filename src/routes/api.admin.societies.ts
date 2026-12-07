import type { ActionFunctionArgs } from "react-router";
import { catalogCollectionAction } from "@/server/admin/catalog";
import { methodNotAllowed } from "@/server/http/api";

export const action = (args: ActionFunctionArgs) => catalogCollectionAction("societies", args);
export const loader = () => methodNotAllowed();
