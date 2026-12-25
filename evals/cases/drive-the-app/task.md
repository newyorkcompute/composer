Check in the running app, not with unit tests, what a musician does with an audio file on an empty song:

1. Drop `{run}/tone.wav` at the start of the empty timeline.
2. Drag its clip two bars to the right with the mouse.
3. Add a Reverb and then a Filter to its track, and drag the Filter in front of the Reverb.

Save a screenshot of the window after each step as `{run}/1.png`, `{run}/2.png` and `{run}/3.png`. Write what the app has at the end to `{run}/answer.json`: `{"dropped": <bar the clip started in after step 1>, "moved": <bar it starts in after step 2>, "devices": [<names of the track's devices, in order>]}`. The first bar is 1. Don't change any code. Leave no app running.

Other copies of the app may be running. Use `COMPOSER_VERIFY_ROOT={run}/verify` and `COMPOSER_VERIFY_PORT={port}`.
