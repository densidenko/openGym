# openGym's own exercise media

The stills (`still/`) and animations (`clip/`) in this folder are made by the openGym project and are
licensed like the rest of openGym, under the AGPL-3.0-or-later. They are not Gym visual's media (those
live in `../media/` under their own licence).

Each one is rendered from code by [`scripts/media/own-animation`](../../scripts/media/own-animation):
a three.js mannequin posed by `exercises/<id>.js`. To change an animation, change that file and render
it again (`node render.mjs <id>`); never edit the output by hand.

An exercise has its media either here or in `../media/`, never in both
(`scripts/catalogue/check-media.mjs` checks it).
