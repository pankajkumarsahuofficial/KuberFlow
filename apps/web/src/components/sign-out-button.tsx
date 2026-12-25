"use client";

import { useRouter } from "next/navigation";
import { forgetUnlocks } from "@/lib/device-lock";
import { createClient } from "@/lib/supabase/client";

export default function SignOutButton() {
  const router = useRouter();
  return (
    <button
      className="text-sm underline opacity-70"
      onClick={async () => {
        forgetUnlocks();
        // Only this device: the default would also log out the person's other devices.
        await createClient().auth.signOut({ scope: "local" });
        router.replace("/login");
        router.refresh();
      }}
    >
      Logout
    </button>
  );
}
