// Who is using one of the site's own AI pages (/connect, the consent page)
// and what they may set up there. Shared by app/connect and app/api/mcp-*.
import { identityFrom } from "@/lib/mcp/grants";
import { loadPerson } from "@/lib/mcp/session";

const hasViewAs = (cookieHeader) => /(?:^|;\s*)view_as=[^;]+/.test(String(cookieHeader || ""));

// { identity, person, canWrite, canAdmin, superAdmin } or { error, status }.
// A super admin "viewing as" someone is refused: impersonation on the site
// is read-only, and an AI connection made then would act for the other person.
export async function pageVisitor(cookieHeader) {
  const identity = await identityFrom({ auth: async () => (await import("@/auth")).auth() });
  if (!identity) return { error: "Sign in first.", status: 401 };
  if (hasViewAs(cookieHeader)) return { error: "You're viewing as someone else. Exit view-as to manage AI connections.", status: 403 };
  const person = await loadPerson(identity);
  return {
    identity,
    person,
    canWrite: true,
    canAdmin: !!(person?.admin || person?.clubAdmin),
    superAdmin: !!person?.admin
  };
}

// A grant as /connect lists it: never its tokens or identity details.
export const grantView = (g) => ({
  id: g.id,
  kind: g.kind,
  name: g.clientName,
  scopes: g.scopes,
  createdAt: g.createdAt,
  expiresAt: g.expiresAt,
  lastUsedAt: g.lastUsedAt
});
