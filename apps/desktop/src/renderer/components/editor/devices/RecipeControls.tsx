import type { ReactNode } from "react";
import { Knob } from "@composer/ui";
import { formatRecipeKnob, recipeKnobValue, withRecipeValues } from "@composer/song/recipe-knobs";
import type { RecipeKnob } from "@composer/song/recipes";
import { parseTrackInsertParamValue } from "@composer/song/track-insert-format";
import type { RecipeInsert } from "@composer/song/track-inserts";
import { RecipeActions } from "./RecipeActions";
import type { InsertEditing } from "./useInsertEditing";

/** About a hundred steps from one end to the other, or a step for each whole Hz. */
function stepOf({ min, max, unit }: RecipeKnob): number {
  const step = 10 ** Math.floor(Math.log10((max - min) / 100));
  return unit === "Hz" ? Math.min(1, step) : step;
}

/** The dial of a knob with choices goes from one to the next. */
function dialOf(knob: RecipeKnob) {
  const { min, max, value, choices } = knob;
  if (!choices) {
    return {
      scale: { min, max, step: stepOf(knob), default: value },
      toDial: (at: number) => at,
      toValue: (at: number) => at,
    };
  }
  const nearest = (at: number) =>
    choices.reduce((best, choice, index) => (Math.abs(choice - at) < Math.abs(choices[best]! - at) ? index : best), 0);
  return {
    scale: { min: 0, max: choices.length - 1, step: 1, default: nearest(value) },
    toDial: nearest,
    toValue: (at: number) => choices[at]!,
  };
}

/** The knobs of an effect that someone described in words. */
export function RecipeControls({
  insert,
  editing,
  disabled,
  automateButton,
}: {
  insert: RecipeInsert;
  editing: InsertEditing;
  disabled: boolean;
  automateButton: (knobId: string) => ReactNode;
}) {
  return (
    <div className="editor-device-body">
      <div className="editor-device-params">
        {insert.recipe.knobs.map((knob) => {
          const { scale, toDial, toValue } = dialOf(knob);
          return (
            <Knob
              key={knob.id}
              label={knob.name}
              scale={scale}
              value={toDial(recipeKnobValue(insert, knob))}
              format={(at) => formatRecipeKnob(knob, toValue(at))}
              parse={(text, at) => {
                const typed = parseTrackInsertParamValue(knob, text, toValue(at));
                return typed === null ? null : toDial(typed);
              }}
              disabled={disabled}
              action={automateButton(knob.id)}
              onBegin={editing.begin}
              onPreview={(at) =>
                editing.preview(withRecipeValues(editing.inserts, insert.id, { [knob.id]: toValue(at) }))
              }
              onCommit={() => editing.commit()}
              onCancel={editing.cancel}
            />
          );
        })}
      </div>
      <RecipeActions insert={insert} editing={editing} disabled={disabled} />
    </div>
  );
}
