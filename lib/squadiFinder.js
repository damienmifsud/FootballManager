// Finding a team on Squadi. A team's draw is set up from the address of its
// fixtures page there (lib/feedLinks.js): the address carries the year, the
// organisation, the competition, the age group (Squadi's division) and the
// team. The first three are the same for every team in a competition, so the
// competitions this site's teams play in are kept here with those already
// chosen, and the person setting a team up only picks the age group and team.
//
// Squadi makes a new competition each year, so each entry is one year's. Add
// next year's when Squadi shows it: choose it on the fixtures page and copy the
// yearId, organisationKey and competitionUniqueKey from the address.
//
// Kangaroos (2026: organisation Metro Region, competition Metro Coles MiniRoos
// & U12) had no 2027 competition on Squadi on 10 Dec 2026, so it is found from
// the plain fixtures page for now.
//
// Pure: no store, no requests.

export const SQUADI_FIXTURES_PAGE = "https://registration.squadi.com/liveScoreSeasonFixture";

export const SQUADI_FINDERS = [
  {
    id: "fq-academy-2027", name: "FQ Academy Leagues U9 - U12", year: "2027", organisation: "Football Queensland",
    division: /fqa|academy/i,
    yearId: "9", organisationKey: "74f39f3a-6e73-48a8-b837-705aba4c4512", competitionUniqueKey: "51b128e2-c6ac-4416-8ae6-dc59504cdaf2"
  }
];

// The fixtures page with a competition already chosen, every age group shown.
export const finderLink = (f) =>
  `${SQUADI_FIXTURES_PAGE}?yearId=${f.yearId}&locked=false&organisationKey=${f.organisationKey}&competitionUniqueKey=${f.competitionUniqueKey}&divisionId=All`;

// The competitions to offer a team, the one its division names first:
//   [{ id, name, year, organisation, link, likely }]
export function squadiFinders(division = "") {
  const d = String(division || "");
  return SQUADI_FINDERS
    .map((f) => ({ id: f.id, name: f.name, year: f.year, organisation: f.organisation, link: finderLink(f), likely: !!d.trim() && f.division.test(d) }))
    .sort((a, b) => Number(b.likely) - Number(a.likely));
}
