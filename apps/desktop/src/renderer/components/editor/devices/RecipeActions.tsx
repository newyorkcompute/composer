import { useSyncExternalStore } from "react";
import { Bookmark, ChevronDown } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@composer/ui/components/menu";
import { toast } from "@composer/ui/components/toast";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@composer/ui/components/popover";
import { forgetPlugin, getMyPlugins, howKept, keepPlugin, subscribeMyPlugins } from "@/lib/editor/my-plugins";
import { recipeWords } from "@/lib/editor/recipe-words";
import { recipeAsTurned, recipeVersions, withRecipeVersion } from "@composer/song/recipe-versions";
import type { Recipe } from "@composer/song/recipes";
import type { RecipeInsert } from "@composer/song/track-inserts";
import type { InsertEditing } from "./useInsertEditing";

const SAVE_TITLES = {
  no: "Keep it in My plugins, for other songs",
  differently: "Replace the one with this name in My plugins",
  yes: "Take it out of My plugins",
};

function VersionMenu({ insert, editing, disabled }: RecipeActionsProps) {
  const versions = recipeVersions(insert);
  if (versions.length === 1) return null;
  const current = insert.version ?? 1;
  return (
    <Menu>
      <MenuTrigger variant="ghost" size="xs" disabled={disabled}>
        Version {current}
        <ChevronDown size={11} aria-hidden />
      </MenuTrigger>
      <MenuContent side="top" align="start" aria-label={`Versions of ${insert.recipe.name}`}>
        <MenuRadioGroup
          name={`version-${insert.id}`}
          value={String(current)}
          onValueChange={(next) => editing.commit(withRecipeVersion(editing.inserts, insert.id, Number(next)))}
          tight
        >
          {versions.toReversed().map(({ version, recipe }) => (
            <MenuRadioItem key={version} value={String(version)} label={`Version ${version}`} closeOnSelect>
              Version {version}
              {recipe.name === insert.recipe.name ? null : `, ${recipe.name}`}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** What the effect is made of. */
function Inside({ recipe }: { recipe: Recipe }) {
  return (
    <Popover>
      <PopoverTrigger variant="ghost" size="xs">Inside</PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-88">
        <PopoverTitle>Inside {recipe.name}</PopoverTitle>
        {/* Long lists scroll, also with the keyboard. */}
        <div className="mt-2 max-h-72 overflow-y-auto" role="region" aria-label="Blocks" tabIndex={0}>
          <dl className="editor-recipe-blocks">
            {recipeWords(recipe).map(({ id, kind, from }) => (
              <div key={id} className="contents">
                <dt>{kind}</dt>
                <dd>{from}</dd>
              </div>
            ))}
          </dl>
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface RecipeActionsProps {
  insert: RecipeInsert;
  editing: InsertEditing;
  disabled: boolean;
}

/** Goes to another version of a described effect, shows what is inside, and keeps it for other songs. */
export function RecipeActions(props: RecipeActionsProps) {
  const recipe = recipeAsTurned(props.insert);
  const kept = howKept(useSyncExternalStore(subscribeMyPlugins, getMyPlugins), recipe);
  const isKept = kept === "yes";
  const toggle = () => {
    try {
      if (isKept) forgetPlugin(recipe.name);
      else keepPlugin(recipe);
    } catch (error) {
      console.error("My plugins could not be stored:", error);
      toast.error("Couldn’t change My plugins. Composer’s storage may be full.");
    }
  };
  return (
    <div className="editor-device-actions">
      <VersionMenu {...props} />
      <Inside recipe={recipe} />
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="ml-auto"
        aria-label={`${isKept ? "Saved" : "Save"} ${recipe.name} in My plugins`}
        title={SAVE_TITLES[kept]}
        onClick={toggle}
      >
        <Bookmark size={11} fill={isKept ? "currentColor" : "none"} aria-hidden />
        {isKept ? "Saved" : "Save"}
      </Button>
    </div>
  );
}
