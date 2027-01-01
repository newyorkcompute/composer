/** On every cached page that shows an account's profile, songs or followers. Renew it after a change to any of them. */
export const accountTag = (accountId: string) => `account:${accountId}`;

/** On every cached page of a song or person. An account that goes takes its likes, comments and follows from any of them. */
export const ALL_ACCOUNTS_TAG = "accounts";

/** On every cached "not found". Renew it after something gets an address, since someone may have tried it before. */
export const NOT_FOUND_TAG = "account-not-found";
