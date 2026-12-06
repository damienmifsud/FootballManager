import { PHONES } from "@/components/site/phones";

// A phone on the public site, as the design canvas draws it in its opening
// state (components/site/phones.js): the app's own class names and styles
// (the canvas's app.css, in public/site-assets/fm.css) with its demo data.
//
// This is the build's first stage: each phone is its opening screen, and
// nothing on it answers a tap yet, so it is `inert`: its buttons can't be
// focused or pressed, and screen readers skip it in favour of the caption the
// page gives it. Making them work as they do on the canvas is the second stage.
//
// The markup is our own, from the canvas, fixed when the site is built: no
// visitor's input reaches it.
export default function Phone({ id }) {
  if (!Object.hasOwn(PHONES, id)) throw new Error("No phone called " + id);
  return <div className="fm-phone-host" data-phone={id} inert dangerouslySetInnerHTML={{ __html: PHONES[id] }} />;
}
