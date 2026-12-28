# Restyle the majlis

One Emirati sitting room you can change: four seating fabrics, four back walls, three metals and three times of day. 144 versions of the same photograph, and everything you didn't touch stays where it was.

Open it: https://mohdimran32000.github.io/majlis-configurator/

![The majlis in late afternoon light](preview.jpg)

## How it works

The room is one AI picture made with Nano Banana. Every option is an edit of that picture, checked to line up with it to the pixel, and stored as a small crop. The page adds only the differences on the graphics card:

    out = room + (seating - room) + (wall - room) + (metal - room)

So 30 small pictures (1.8 MB) give all 144 rooms. The light slider blends between the hours: what gets darker goes first, what lights up comes after, so the lamps come on once the sun has gone.

- The walnut wall is built from a photo of walnut veneer (Poly Haven, CC0) and lit by the room picture.
- Options in the afternoon and at night are the morning picture times the measured change in light, pixel by pixel.
- The three close-ups are 3D renders made in Blender.

The room isn't real, and nothing in it is for sale. It is a personal experiment. I built it by directing AI coding agents (Claude Code).

Idea: [Matt Rothenberg's bathroom configurator](https://x.com/mattrothenberg/status/2131406201556517360).

## Run it

Plain HTML, CSS and JavaScript, no build step. Any static server works:

    python -m http.server 8000

Then open http://localhost:8000. Opening index.html straight from the disk won't work, because browsers block picture access there.

A look can be shared by its address, for example `#sadu-gypsum-black-golden`.

## Licence

Code: MIT. Typeface: Archivo, SIL Open Font License 1.1.
