"use client";
import "@/lib/clientStorage"; // sets window.storage before the dashboard mounts
import { useLayoutEffect } from "react";
import dynamic from "next/dynamic";
import { setPageView, clearPageView } from "@/lib/pageView";

const Dashboard = dynamic(() => import("@/components/Dashboard"), { ssr: false });

// Thin client host for the dashboard. Team and hat switching, sign out and the
// club admin link all live in the dashboard's own context bar under the
// header (components/Dashboard.jsx), so nothing floats over the content.
// canSwitch is accepted for compatibility with app/page.jsx; the bar decides
// what to show from /api/me.
//
// view is the team, hat and view-as the page was opened with (app/page.jsx),
// set for the page's requests (lib/pageView.js) as the page commits. Layout
// effects run before any passive one, so it's set before the dashboard asks
// for anything, and only a render that commits sets it. Leaving clears it,
// but never the view of the page that replaces this one. The dashboard's own
// requests also name it themselves (PageNamed in components/Dashboard.jsx), as
// one can go after the page has been left.
export default function DashboardHost({ canSwitch = false, view }) { // eslint-disable-line no-unused-vars
  useLayoutEffect(() => {
    const mine = setPageView(view);
    return () => clearPageView(mine);
  }, [view]);
  return <Dashboard view={view} />;
}
