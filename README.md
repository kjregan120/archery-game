# Steppe Archer

Horseback archery on the open steppe, built with plain **JavaScript** and **HTML5 Canvas**. It's made for phones held upright (portrait) and also plays in a desktop browser with the mouse.

You ride a galloping horse across the grasslands. Deer, gazelles, hares, wolves and cranes cross your path. Draw your bow, lead your target, and let fly.

## How to play

- **Drag down** anywhere to draw the bow. The further you pull, the further the arrow flies. **Drag sideways** to aim left or right, slingshot style.
- **Let go** to shoot. While you draw, a dotted arc and a ring show where the arrow will be when it reaches body height. Animals keep moving, so lead them.
- **Ride the rhythm.** The gallop shakes your aim. After the three hoofbeats the horse is briefly airborne and your aim steadies: the ring and the meter in the bottom right turn **gold**. Shoot then for a **steady shot ×2**. (Mounted archers really were trained to release in that airborne moment.)
- **Every hit gives your arrow back.** Cranes give two. Misses cost an arrow, and the game ends when your quiver is empty.
- **Long shots score more**, up to about double at 80 m, and **hit streaks** multiply your points up to ×4.
- **Don't shoot the herder's sheep.** It costs two arrows and your streak.

| Animal | Points | Appears from |
| --- | --- | --- |
| Red deer | 10 | level 1 |
| Gazelle | 15 | level 1 |
| Hare (zigzags) | 25 | level 2 |
| Crane (flies) | 30, +2 arrows | level 3 |
| Sheep | lose 2 arrows | level 3 |
| Wolf | 20 | level 4 |

You level up every 5 animals. Each level the horse runs faster, the animals move faster and more often, and the gallop shakes your aim harder.

Keys: `P`/`Esc` pause · `M` mute · `Enter` start.

## Running

Open `index.html`, or serve the folder with any static server (for example `python -m http.server`). There's no build step and nothing to download: every sprite is drawn on the canvas and every sound is synthesized with the Web Audio API.

On a phone held sideways the game asks you to turn it upright. Added to the home screen, it opens full screen in portrait (`manifest.webmanifest`).

Add `?debug` to the URL to expose `window.steppe` (animals, aim, launch maths) for testing in the console.

## Files

```
index.html            page, menus
css/style.css         portrait layout, menus, buttons
js/main.js            game engine, 3D projection, sprites, audio
manifest.webmanifest  home-screen install (portrait, full screen)
icon.svg              app icon
```

## Credits

Based on the original Archery Game (v1–v3, 2018 SoloLearn 2D Web Game Contest winner) by **Adnan Zawad Toky**, [Archery Game](https://github.com/Adnan-Toky/archery-game).

## License

[MIT](LICENSE) © Adnan Zawad Toky
