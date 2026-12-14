import { Outlet } from "react-router";
import Navbar from "@/components/Navbar";

// Keep the dock mounted while its tab highlight transitions between pages.
export default function BranchLayout() {
  return <><Navbar /><Outlet /></>;
}
