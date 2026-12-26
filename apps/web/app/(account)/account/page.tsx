import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Button } from "@/components/form-controls";
import { currentAccount } from "@/lib/account";
import { accountPlan, PLAN_NAMES } from "@/lib/plan";
import { signInPath } from "@/lib/next-path";

import { signOut } from "./actions";

export const metadata: Metadata = { title: "Your account" };

export default function AccountPage() {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Your account</h1>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <AccountDetails />
      </Suspense>
    </>
  );
}

async function AccountDetails() {
  const account = await currentAccount();
  if (!account) redirect(signInPath("/account"));
  const plan = await accountPlan(account.id);
  return (
    <>
      <section className="flex flex-col gap-1 rounded-xl bg-card p-6">
        <h2 className="text-lg font-semibold">{PLAN_NAMES[plan]}</h2>
        <p className="break-words text-muted-foreground">Signed in as {account.email}</p>
      </section>
      <form action={signOut}>
        <Button>Sign out</Button>
      </form>
    </>
  );
}
