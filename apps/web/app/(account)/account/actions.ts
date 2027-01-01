"use server";

import type { Route } from "next";
import { updateTag } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { currentAccount } from "@/lib/account";
import { count } from "@/lib/analytics";
import { deleteAccount } from "@/lib/delete-account";
import { signInPath } from "@/lib/next-path";
import { ALL_ACCOUNTS_TAG } from "@/lib/songs/account-tag";
import { isPaidPlan } from "@/lib/stripe/catalog";
import { creditsCheckout, planCheckout, portal } from "@/lib/stripe/checkout";
import { personClient } from "@/lib/supabase/clients";

const signOutHere = async () => (await personClient()).auth.signOut({ scope: "local" });

/** Signs out this browser only. Composer on the Mac stays signed in. */
export async function signOut() {
  await signOutHere();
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
  const checkout = await planCheckout(account, plan, site);
  if (checkout) await count("checkout started", { product: plan });
  redirect((checkout ?? "/account") as Route);
}

export async function buyCredits() {
  const { account, site } = await signedIn();
  const checkout = await creditsCheckout(account, site);
  if (checkout) await count("checkout started", { product: "credits" });
  redirect((checkout ?? "/account/plan") as Route);
}

export async function openPortal(form: FormData) {
  const { account, site } = await signedIn();
  const page = form.get("page");
  redirect((await portal(account, page === "change" || page === "cancel" ? page : "home", site)) as Route);
}

export async function deleteMyAccount() {
  const { account } = await signedIn();
  try {
    await deleteAccount(account.id);
  } finally {
    // If a step failed, the songs can still be gone.
    updateTag(ALL_ACCOUNTS_TAG);
  }
  await signOutHere();
  redirect("/account/deleted");
}
