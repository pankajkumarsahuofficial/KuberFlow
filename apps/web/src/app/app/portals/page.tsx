import { redirect } from "next/navigation";

/** Portal data is part of the Data page now; old links and messages still point here. */
export default function PortalsPage() {
  redirect("/app/sync#incometax");
}
