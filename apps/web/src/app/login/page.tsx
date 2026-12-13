import type { Metadata } from "next";
import { Suspense } from "react";
import LinkError from "./link-error";
import LoginForm from "./login-form";
import { supabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Login" };

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-6 py-16">
      <h1 className="text-2xl font-semibold">Kuberflow me login karein</h1>
      <Suspense fallback={null}>
        <LinkError />
      </Suspense>
      {supabaseConfigured ? (
        <LoginForm />
      ) : (
        <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
          Login abhi setup nahi hua: NEXT_PUBLIC_SUPABASE_URL aur NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY set karein.
        </p>
      )}
    </main>
  );
}
