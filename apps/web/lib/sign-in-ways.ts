import "server-only";

/** The name that Supabase knows ChatGPT by. It has to be the identifier of the custom provider there. */
export const CHATGPT_PROVIDER = "custom:chatgpt";

/** OpenAI only lets sites in that it gave a client ID, so this stays off until one is set up in Supabase. */
export const offersChatGpt = () => process.env.CHATGPT_SIGN_IN === "on";
