"use client";

import { useEffect, useRef } from "react";
import { Card } from "@/components/ui";

/** The one form on a page where something is typed in by hand. Links ending in #add open the page at this form. */
export default function AddCard(props: React.ComponentProps<typeof Card>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The form often appears only after the page's data has loaded, too late for the browser's own jump.
    if (window.location.hash !== "#add") return;
    const show = () => box.current?.scrollIntoView({ block: "start" });
    show();
    // Parts above the form may still be loading and push it down; follow it until the user takes over.
    const grow = new ResizeObserver(show);
    grow.observe(document.body);
    const stop = () => grow.disconnect();
    const timer = window.setTimeout(stop, 3000);
    const events = ["pointerdown", "wheel", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, stop, { once: true, passive: true }));
    return () => {
      stop();
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, stop));
    };
  }, []);
  return (
    <div id="add" ref={box} className="scroll-mt-4">
      <Card {...props} />
    </div>
  );
}
