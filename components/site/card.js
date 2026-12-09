// The design system's Card (design/public-site-2026-12/ds, components/core/Card.jsx),
// as that component draws it: a white card on paper. The converter
// (scripts/public-site/convert.mjs) draws each canvas Card as a
// <div className="card" style={CARD}>.
export const CARD = {
  background: "var(--surface-card)",
  border: "1px solid var(--border-hairline)",
  borderRadius: "var(--r-card)",
  padding: "var(--sp-4)",
  boxShadow: "var(--shadow-card)",
  marginBottom: 14
};
