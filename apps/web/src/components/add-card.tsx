"use client";

import { useEffect, useRef } from "react";
import { Card } from "@/components/ui";

/** The one form on a page where something is typed in by hand. Links ending in #add open the page at this form. */
export default function AddCard(props: React.ComponentProps<typeof Card>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The form often appears only after the page's data has loaded, too late for the browser's own jump.
    if (window.location.hash === "#add") box.current?.scrollIntoView({ block: "start" });
  }, []);
  return (
    <div id="add" ref={box} className="scroll-mt-4">
      <Card {...props} />
    </div>
  );
}
