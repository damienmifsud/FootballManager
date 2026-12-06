"use client";
import "@/lib/clientStorage"; // sets window.storage before the dashboard mounts
import { useEffect } from "react";
import dynamic from "next/dynamic";
import { setPageView, clearPageView } from "@/lib/pageView";

const Dashboard = dynamic(() => import("@/components/Dashboard"), { ssr: false });

// Thin client host for the dashboard. Team and hat switching, sign out and the
// club admin link all live in the dashboard's own context bar under the
// header (components/Dashboard.jsx), so nothing floats over the content.
// canSwitch is accepted for compatibility with app/page.jsx; the bar decides
// what to show from /api/me.
//
// view is the team, hat and view-as the page was opened with (app/page.jsx).
// It's set before the dashboard asks for anything, as this renders first and
// the dashboard's own requests come from its effects, and set again on
// mounting for React's strict-mode remount; leaving the page clears it.
export default function DashboardHost({ canSwitch = false, view }) { // eslint-disable-line no-unused-vars
  setPageView(view);
  useEffect(() => {
    setPageView(view);
    return () => clearPageView(view);
  }, [view]);
  return <Dashboard view={view} />;
}
