import { redirect } from "react-router";

/**
 * `/admin/dashboard` is the overview now.
 *
 * The old address is kept because it was linked from the workspace shell, the
 * sign-in hand-off and a few emails; a redirect preserves those links without
 * keeping a second implementation of the same page.
 */
export function loader() {
  return redirect("/admin", 301);
}
