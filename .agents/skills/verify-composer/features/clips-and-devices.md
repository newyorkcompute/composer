# Clips and devices

An audio file dropped on the arrangement becomes a clip on a new track. The clip moves with the mouse, and effects are added to its track and put in order in the Devices panel.

## Sub-features

- `clip-drop`: drop an audio or MIDI file to make a track with a clip.
- `clip-move`: drag a clip along the timeline. It snaps to the grid.
- `device-add`: add an effect to a track.
- `device-order`: drag an effect in front of another.

## How to get to it (user POV)

- Drag a file from the file manager onto the empty area below the tracks.
- Drag the clip by its body.
- Click FX on the track header, then Add device in the panel below.
- Drag a device by its grip.

## Driving it with control-composer

Preconditions:

- `doctor` reports `transport: true`.
- An audio file such as `loop.wav`. The track takes the file's name.

- **Drop.** Run `node .agents/skills/verify-composer/control-composer.mjs drop --path loop.wav --at start`. `added` lists `group "loop track"` and `group "loop on loop, selected"`, which is the clip.
- **Move.** Run `node .agents/skills/verify-composer/control-composer.mjs drag --role group --name "loop on loop, selected" --by 192,0`. `movedBy` is `[192,0]`, two 4/4 bars. A screenshot shows the clip under bar 3 of the ruler.
- **Open the devices.** Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "loop FX 0 on"`. The number counts the effects that are on.
- **Add.** Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Add device"`, then `node .agents/skills/verify-composer/control-composer.mjs click --role menuitem --name "Reverb"`. A snapshot shows `Move Reverb`, `Reverb on` and `Remove Reverb`.
- **Order.** With a Filter behind the Reverb, run `node .agents/skills/verify-composer/control-composer.mjs drag --role button --name "Move Filter" --to-role button --to-name "Move Reverb"`. A snapshot lists `Move Filter` before `Move Reverb`.
- **Proof.** Capture the arrangement and the Devices panel. Run `node .agents/skills/verify-composer/control-composer.mjs screenshot --path evidence/clips-and-devices/order.png`.

## Gotchas

- The clip's name ends in `selected` or `not selected`. Opening the devices deselects it. Take the name from a fresh snapshot.
- The first sound of an empty song goes to bar 1 wherever it is dropped, and can set the song's tempo and key.
- The sample library has a filter named FX. The track's button is `loop FX 0 on`.
- `drop` sends the page's own drop event. It proves the import, not the drag inside the operating system's file manager.
