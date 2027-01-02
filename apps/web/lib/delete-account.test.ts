import Stripe from "stripe";
import { beforeEach, expect, it, vi } from "vitest";

import { deleteAccount } from "./delete-account";

/** Everything that was deleted or ended, in order. */
let done: string[];
let customer: { id: string; deleted?: true } | null;
let songs: string[];
/** Their own covers, by song. */
let covers: Record<string, string>;
let pictures: { picture: string | null; cover_picture: string | null } | null;
/** The step that fails, such as "remove files". */
let broken: string | null;
let authError: { code: string } | null;

function step(name: string) {
  if (broken === name) throw new Error(name);
  done.push(name);
}

vi.mock("./supabase/clients", () => ({
  serverClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: (column: string, value: string) => {
          // Anything wider would delete what belongs to someone else.
          expect([column, value]).toEqual([table === "accounts" ? "id" : "account_id", "ana"]);
          return table === "accounts"
            ? { maybeSingle: async () => ({ data: { stripe_customer_id: customer?.id ?? null }, error: null }) }
            : table === "profiles"
              ? { maybeSingle: async () => ({ data: pictures, error: null }) }
              : { limit: async (most: number) => ({ data: songs.slice(0, most).map((id) => ({ id, cover_picture: covers[id] ?? null })), error: null }) };
        },
      }),
      delete: () => ({
        in: (_: string, ids: string[]) => ({
          select: async () => {
            step(`delete ${ids.length} songs`);
            songs = songs.filter((id) => !ids.includes(id));
            return { data: ids.map((id) => ({ cover_picture: covers[id] ?? null })), error: null };
          },
        }),
      }),
    }),
    storage: {
      from: () => ({
        remove: async (files: string[]) => {
          step(files.length > 2 ? `remove ${files.length} files` : `remove ${files.join(" ")}`);
          return { error: null };
        },
      }),
    },
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          step(`delete ${id}`);
          return { error: authError };
        },
      },
    },
  }),
}));

vi.mock("./stripe/client", () => ({
  requireStripe: () => ({
    stripe: new Stripe("sk_test_1", {
      maxNetworkRetries: 0,
      httpClient: Stripe.createFetchHttpClient(async (url: RequestInfo | URL, request?: RequestInit) => {
        const path = new URL(String(url)).pathname.replace("/v1/", "");
        if (request?.method === "GET") {
          return Response.json(path === "checkout/sessions" ? { data: [{ id: "cs_1" }], has_more: false } : customer);
        }
        step(`${request?.method} ${path}`);
        return Response.json({});
      }),
    }),
  }),
}));

beforeEach(() => {
  done = [];
  customer = { id: "cus_ana" };
  songs = ["one", "two"];
  covers = {};
  pictures = null;
  broken = null;
  authError = null;
});

it("ends payments, removes the songs' files, and then deletes the account", async () => {
  await deleteAccount("ana");
  expect(done).toEqual([
    "POST checkout/sessions/cs_1/expire",
    "DELETE customers/cus_ana",
    "remove one.mp3 two.mp3",
    "delete 2 songs",
    "delete ana",
  ]);
});

it("removes their own covers", async () => {
  customer = null;
  covers = { two: "two-cover.jpg" };
  await deleteAccount("ana");
  expect(done).toEqual(["remove one.mp3 two.mp3", "remove two-cover.jpg", "delete 2 songs", "delete ana"]);
});

it("removes the pictures of their page", async () => {
  customer = null;
  songs = [];
  pictures = { picture: "ana-face.jpg", cover_picture: null };
  await deleteAccount("ana");
  expect(done).toEqual(["remove ana-face.jpg", "delete ana"]);
});

it("needs neither payments nor songs", async () => {
  customer = null;
  songs = [];
  await deleteAccount("ana");
  expect(done).toEqual(["delete ana"]);
});

it("deletes the songs of someone who has very many", async () => {
  songs = Array.from({ length: 150 }, (_, index) => `song${index}`);
  await deleteAccount("ana");
  expect(songs).toEqual([]);
  expect(done).toContain("remove 100 files");
  expect(done).toContain("remove 50 files");
});

it("keeps the account while its plan can't be ended", async () => {
  broken = "DELETE customers/cus_ana";
  await expect(deleteAccount("ana")).rejects.toThrow();
  expect(done).toEqual(["POST checkout/sessions/cs_1/expire"]);
  expect(songs).toHaveLength(2);
});

it("goes on where an earlier try stopped", async () => {
  broken = "remove one.mp3 two.mp3";
  await expect(deleteAccount("ana")).rejects.toThrow(broken);
  expect(done).not.toContain("delete ana");

  broken = null;
  done = [];
  customer = { id: "cus_ana", deleted: true };
  await deleteAccount("ana");
  expect(done).toEqual(["remove one.mp3 two.mp3", "delete 2 songs", "delete ana"]);
});

it("is fine with an account that another tab just deleted, and with no other problem", async () => {
  authError = { code: "user_not_found" };
  await deleteAccount("ana");
  authError = { code: "unexpected_failure" };
  await expect(deleteAccount("ana")).rejects.toEqual(authError);
});
