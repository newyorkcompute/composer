"use server";

import type { Route } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { currentAccount } from "@/lib/account";
import { signInPath } from "@/lib/next-path";
import { isPaidPlan } from "@/lib/stripe/catalog";
import { creditsCheckout, planCheckout, portal } from "@/lib/stripe/checkout";
import { personClient } from "@/lib/supabase/clients";

/** Signs out this browser only. Composer on the Mac stays signed in. */
export async function signOut() {
  await (await personClient()).auth.signOut({ scope: "local" });
  redirect("/");
}

async function signedIn() {
  const account = await currentAccount();
  if (!account) redirect(signInPath("/account"));
  // Next.js only runs an action when this is our own address.
  const site = (await headers()).get("origin");
  if (!site) throw new Error("The browser didn't say which site it is on");
  return { account, site };
}

export async function choosePlan(form: FormData) {
  const { account, site } = await signedIn();
  const plan = form.get("plan");
  if (!isPaidPlan(plan)) redirect("/account/plan");
  redirect(((await planCheckout(account, plan, site)) ?? "/account") as Route);
}

export async function buyCredits() {
  const { account, site } = await signedIn();
  redirect(((await creditsCheckout(account, site)) ?? "/account/plan") as Route);
}

export async function openPortal(form: FormData) {
  const { account, site } = await signedIn();
  const page = form.get("page");
  redirect((await portal(account, page === "change" || page === "cancel" ? page : "home", site)) as Route);
}
