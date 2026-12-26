import { redirect } from "next/navigation";

/** The list of what to sell is on Tax plan, together with the tax it saves; old links still point here. */
export default function HarvestPage() {
  redirect("/app/tax-plan#harvest");
}
