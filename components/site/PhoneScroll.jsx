"use client";
import { useEffect } from "react";

// Puts each scrolled part of the page's phones where the canvas opens it (a
// planner at its lineup, components/site/Phone.jsx): the capture marks those
// parts with data-scroll-top / data-scroll-left. Draws nothing.
export default function PhoneScroll() {
  useEffect(() => {
    for (const el of document.querySelectorAll(".fm-phone-host [data-scroll-top], .fm-phone-host [data-scroll-left]")) {
      // At once: the app's screens scroll smoothly, and a scroll still under
      // way as the page settles can be cut short.
      el.scrollTo({ top: Number(el.dataset.scrollTop || 0), left: Number(el.dataset.scrollLeft || 0), behavior: "instant" });
    }
  }, []);
  return null;
}
