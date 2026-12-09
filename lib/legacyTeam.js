// The original single team ("default"), from before a site could hold several.
// It is there when the site names it by its calendar key (CALENDAR_KEY) or
// still carries the code it once had (SITE_PASSWORD), which now opens nothing:
// everyone signs in with their own email. Callers use it only where TEAMS
// names no team (lib/teams.js, lib/store.js). Its own module, so the store
// and the registry can both read it without importing each other.
export const legacySingleTeam = (env = process.env) => !!(env.CALENDAR_KEY || env.SITE_PASSWORD);
