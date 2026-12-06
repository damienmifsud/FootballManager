import LeaguePage from "@/components/LeaguePage";
import { openedView } from "@/lib/openedView";

// A team's league page: its draw on Squadi and the coach's set-up for it
// (components/LeaguePage.jsx). Like the team hub (app/page.jsx), it is opened
// for the team and hat the cookies choose as it renders, and names them on
// every request it makes, so another tab choosing another team since can't
// move what it saves or syncs.
export default async function Page() {
  const view = await openedView();
  return <LeaguePage {...(view ? { view } : {})} />;
}
