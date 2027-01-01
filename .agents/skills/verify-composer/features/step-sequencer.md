# Step sequencer

A grid in the bottom panel for clips of drum tracks, with a row for each sound and a column for each sixteenth note.

## Sub-features

- `draw`: a click adds or removes a hit, a drag across draws or erases, and a drag up or down sets the loudness.
- `beat`: ready-made beats, the length in bars, and swing.
- `rows`: each row's menu fills or clears it, and its name plays the sound.
- `notes`: **Notes** shows the same clip in the piano roll.

## How to get to it (user POV)

- Double-click a clip on a track that plays a drum kit.
- Select a drum track without a clip, open **Clip** in the bottom panel, and press **New beat**.

## Driving it with control-composer

Preconditions: a 4/4 MIDI file with a track named `Drums` on the percussion channel (10), and no clap on step 5, is on the timeline (`drop --path drums.mid --at start`), and its clip is open.

- Add a hit: `drag --role button --name "Clap, bar 1, step 5" --by 0,0`. The step's name gains `75% loud`.
- Start from a beat: `click --role button --name "Start from a beat"`, then `click --role menuitem --name "House"`. The grid has 16 steps and **Bars** shows 1.
- See it as notes: `click --role radio --name "Notes"`. The piano roll shows the same hits.

## Gotchas

- `click` calls the DOM click, which a step takes for the keyboard's. It works, but doesn't test the pointer.
- An imported clip ends with its last note, so **Bars** can show a number such as 1.94.
- Steps outside the view are not in the page until you scroll to them.
