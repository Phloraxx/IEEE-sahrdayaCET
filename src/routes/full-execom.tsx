import { redirect } from "react-router";

export function loader() {
  return redirect("/societies#core-team", 301);
}
