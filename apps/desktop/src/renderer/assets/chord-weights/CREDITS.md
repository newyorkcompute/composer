# Chord weights

`weights.json` holds 218 numbers that `lib/audio/chord-detection.ts` uses to name
major and minor chords. For each chord type there is one row per part of its input
(bass, middle, treble, all three, then the windows 1 before, 1 after, 2 before and
2 after) with a weight for each semitone above the root. They were fitted by logistic
regression, and contain no audio.

They were learned from:

- [GuitarSet](https://doi.org/10.5281/zenodo.3371780) by Qingyang Xi, Rachel M.
  Bittner, Johan Pauwels, Xuzhou Ye and Juan P. Bello,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): 180 accompaniments.
- [Tiny AAM](https://doi.org/10.5281/zenodo.6771120), from the Artificial Audio
  Multitracks Dataset by Fabian Ostermann and Igor Vatolkin,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): 20 mixes, and their drum
  and bass parts as examples without chords.
- [Schubert Winterreise Dataset](https://doi.org/10.5281/zenodo.10839767) by Christof
  Weiß and others, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/): the
  chord labels, with the 1933 recording, which is in the public domain. The 2006
  recording has a non-commercial licence, so it was only used to measure accuracy.

The app's About window shows the credit too.

## Accuracy

Measured on recordings, players or songs left out of the fitting, by beat. A chord
counts as right when its root and its major or minor type are.

| Recordings | Right, of the beats it named | Right, of all beats |
| --- | --- | --- |
| 20 full-band mixes (synthetic) | 96% | 90% |
| 180 guitar accompaniments | 85% | 61% |
| 24 songs for voice and piano, 2006 | 80% | 55% |
| 24 songs for voice and piano, 1933 | 82% | 58% |

It named chords in 5 of 39 drum and bass parts, and in 15 of 180 guitar solos. A
17 MB neural network (ChordMini) got about as many beats right on the guitar and piano
recordings, and named chords in about half of the drum and bass beats.
