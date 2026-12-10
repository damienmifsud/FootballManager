// A club's look: its logo and the colours of its two kits. They are the
// club's, set once by a club admin for every team in it (app/api/club-look),
// and kept in each team's own document (team.logo, logoFill, logoSite, kit),
// where everything that draws a crest or a kit already reads them. A team
// still says which of the two kits it wears. In a club with no club admin
// (lib/directory.js clubHasAdmin) each team's coach sets them, in Team settings.
//
// Pure: no store, no Next imports.

import { sanitizeKit, sanitizeLogo } from "@/lib/teamSetup";
import { cleanFill, ourLogoFill } from "@/lib/clubs";

export const CLUB_SETS_LOOK = "The club sets the logo and kit colours for all its teams. Ask a club admin to change them.";

// The look a team's document holds: { logo, logoFill, logoSite, kit }.
export const lookOf = (team) => ({
  logo: sanitizeLogo(team?.logo) || "", logoFill: ourLogoFill(team), logoSite: typeof team?.logoSite === "string" ? team.logoSite : "", kit: sanitizeKit(team?.kit)
});
export const sameLook = (a, b) => a.logo === b.logo && cleanFill(a.logoFill) === cleanFill(b.logoFill) && a.kit.home === b.kit.home && a.kit.away === b.kit.away;

// A team's part of its document with a look put over it.
export function withLook(team, look) {
  const next = { ...(team || {}) };
  if (look.logo) { next.logo = look.logo; next.logoFill = cleanFill(look.logoFill); } else { delete next.logo; next.logoFill = 1; }
  next.logoSite = look.logoSite || "";
  if (Object.keys(look.kit).length) next.kit = look.kit; else delete next.kit;
  return next;
}
