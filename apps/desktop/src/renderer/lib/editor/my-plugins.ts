import { z } from "zod";
import { recipeSchema } from "@composer/song/recipe-program";
import type { Recipe } from "@composer/song/recipes";
import { isSameData } from "@composer/song/same-data";

const STORAGE_KEY = "composer.myPlugins";

const listeners = new Set<() => void>();
let saved: readonly Recipe[] | undefined;

/** One that this version of Composer can't play is left out, and the rest still works. */
function read(): readonly Recipe[] {
  try {
    const stored = z.array(z.unknown()).parse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]"));
    return stored.flatMap((recipe) => recipeSchema.safeParse(recipe).data ?? []);
  } catch {
    return [];
  }
}

function refresh(next: readonly Recipe[]): void {
  saved = next;
  listeners.forEach((notify) => notify());
}

function write(next: readonly Recipe[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  refresh(next);
}

// Another window of Composer keeps its plugins in the same place.
window.addEventListener("storage", ({ key }) => {
  if (key === STORAGE_KEY) refresh(read());
});

/** The effects that were kept for every song, by name. */
export function getMyPlugins(): readonly Recipe[] {
  saved ??= read();
  return saved;
}

export function subscribeMyPlugins(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

export type PluginKept = "no" | "differently" | "yes";

/** Whether a plugin of this name is kept, and is just like this one. */
export function howKept(plugins: readonly Recipe[], recipe: Recipe): PluginKept {
  const kept = plugins.find(({ name }) => name === recipe.name);
  if (!kept) return "no";
  return isSameData(kept, recipe) ? "yes" : "differently";
}

/**
 * Takes the place of one with the same name. Songs keep their own copies. It starts from what is
 * stored, because another window can have kept one that this window hasn't heard of yet.
 */
export const keepPlugin = (recipe: Recipe): void =>
  write(
    [...read().filter(({ name }) => name !== recipe.name), recipe].sort((one, other) =>
      one.name.localeCompare(other.name),
    ),
  );

export const forgetPlugin = (name: string): void => write(read().filter((plugin) => plugin.name !== name));
