// The team form's pages (components/TeamWizard.jsx PAGES): a step's title, as
// the tests name it, to the page it is on, which is what the form's list of
// pages offers.
const PAGE = { Coaches: "Team", Extras: "Team", "Players and families": "Players", Training: "Players" };
export const pageFor = (title) => PAGE[title] || title;
