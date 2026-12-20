import { redirect, type LoaderFunctionArgs } from "react-router";

// Keep the retired publication closed. Only redirect articles with a successor.
const destinations = new Map([
  ["how-to-become-a-member-of-ieee-for-all-the-socities", "/about#membership"],
  ["what-is-ieee-history-or-future-of-ieee-sahrdaya-sb", "/about"],
  ["achievements-and-highlights-of-ieee", "/about#highlights"],
  ["event-recap-techx-infinia-2024-where-imagination-meets-technology", "/infinia/2024"],
]);

export function loader({ params }: Pick<LoaderFunctionArgs, "params">) {
  const destination = destinations.get(params.slug ?? "");
  if (!destination) throw new Response("Not Found", { status: 404 });
  return redirect(destination, 301);
}
