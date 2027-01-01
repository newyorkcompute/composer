import "server-only";

import { deletePicturesOf } from "./songs/profiles";
import { deleteSongsOf } from "./songs/songs";
import { deleteCustomer } from "./stripe/checkout";
import { serverClient } from "./supabase/clients";

/**
 * Deletes an account for good. Payments end first, so that nobody keeps paying for an account that is gone. If a step
 * fails, the account is still there, and trying again does the rest.
 */
export async function deleteAccount(accountId: string): Promise<void> {
  await deleteCustomer(accountId);
  // The database deletes everything else with the account, but doesn't know about the files.
  await deleteSongsOf(accountId);
  await deletePicturesOf(accountId);
  const { error } = await serverClient().auth.admin.deleteUser(accountId);
  // Another tab may have been faster.
  if (error && error.code !== "user_not_found") throw error;
}
