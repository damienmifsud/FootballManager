import { ICONS } from "@/components/site/icons";

// The design system's icon, drawn as the canvas draws it (components/site/icons.js):
// a 24 x 24 outline in the text's colour, `size` pixels square, hidden from
// screen readers. An unknown name draws nothing.
export default function Icon({ name, size = 20 }) {
  if (!Object.hasOwn(ICONS, name)) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />
  );
}
