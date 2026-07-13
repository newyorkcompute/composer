/** Session lock so transport shortcuts cannot start live playback during a bounce. */

let bounceActive = false;

export function setBounceActive(active: boolean): void {
  bounceActive = active;
}

export function isBounceActive(): boolean {
  return bounceActive;
}
