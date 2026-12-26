import { redirect } from "next/navigation";

/** Brokers are part of the Data page now; old links and bookmarks still point here. */
export default function BrokersPage() {
  redirect("/app/sync");
}
