import { Anton, DM_Sans, DM_Mono, Barlow, Barlow_Condensed } from "next/font/google";

// The public site's type (the canvas's Brand artboard): Anton for display,
// DM Sans for text, DM Mono for labels. The phones also use Barlow and Barlow
// Condensed, as the app's match day planner does. All self-hosted: next/font
// fetches them when the site is built and serves them from this site, so a
// visit asks nothing of Google.
//
// next/font names each family for itself, so the stylesheet asks for them by
// these variables (scripts/public-site/convert.mjs rewrites the canvas's
// font names to them), set on .fm-root (components/site/SitePage.jsx).
const anton = Anton({ weight: "400", subsets: ["latin"], display: "swap", variable: "--fm-f-anton" });
const dmSans = DM_Sans({ subsets: ["latin"], axes: ["opsz"], display: "swap", variable: "--fm-f-dm-sans" });
const dmMono = DM_Mono({ weight: "500", subsets: ["latin"], display: "swap", variable: "--fm-f-dm-mono" });
const barlow = Barlow({ weight: ["400", "500", "600", "700"], subsets: ["latin"], display: "swap", preload: false, variable: "--fm-f-barlow" });
const barlowC = Barlow_Condensed({ weight: ["500", "600", "700"], subsets: ["latin"], display: "swap", preload: false, variable: "--fm-f-barlow-c" });

export const FONT_VARIABLES = [anton, dmSans, dmMono, barlow, barlowC].map((f) => f.variable).join(" ");
