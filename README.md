# Leaf Stream

A small browser game about putting a leaf in a stream after the rain.

You play the kid, not the leaf. Dig a channel through the mud, clear the twigs, splash the water along, and see if you can get your leaf from the garden all the way to the sea. It is made for phones and short waits, and it picks up at the stage you left.

**Play it: [leafstream.ephix.net](https://leafstream.ephix.net)**

## The journey

1. **The garden**: rain spills over the yard until you dig it a way down.
2. **The rocky verge**: rock will not budge, so find the gaps.
3. **The gutter**: clear the silt, go round the wheels and wall off the side drains. Spin off the wheels and hop the drains for points.
4. **The storm drain**: no digging here. Steer through the rubble, and loop up the walls for points. The later you leap, the more it scores.
5. **The beach**: carve the last stretch to the sea, and jump the breakers on the way.

## How to play

- **Dig** by dragging with the stick. **Mud** builds walls.
- **Tap the water behind the leaf** to send a wave that carries it. Too close and you soak it.
- **Ladybirds** climb aboard if you pass them. They dry the leaf out, and their weight makes it faster.
- **In the storm drain**, slide your thumb on the pad to steer. When the ends light up gold, slide all the way to one to loop.
- **Tricks are all timing.** A ring closes on the leaf: act just as it shuts. In the gutter and on the beach, tap by the leaf. Perfect is 300, Great is 200, anything else is 100. Each Great or Perfect in a row multiplies the next, with no limit.
- **Speed is points.** The bonus at the top ticks down until you reach the end of the level. Lost leaves use up time too.
- Finish a run to put three letters on the **top 20**.

## How it works

Plain JavaScript with no build step. The water is a real shallow-water simulation, drawn with WebGL2.

| Path | What it does |
| --- | --- |
| `public/sim.js` | The land, the water and the leaf |
| `public/render.js` | Draws the land and water |
| `public/leaf3d.js` | Draws the leaf in 3D |
| `public/game.js` | Controls, camera, sound and everything on top |
| `public/scores.js` | The top 20 and name entry |
| `src/worker.js` | The scoreboard service, a Cloudflare Worker with a D1 database |
| `sim.test.js` | Plays the stages without graphics |

## Running it

You need [Node.js](https://nodejs.org).

```
npm install
npx wrangler d1 migrations apply leaf-creek --local
npm run dev
```

`npm test` plays every stage and takes a few minutes. For one stage, give a seed and a stage number: `node sim.test.js 7:1`.

## Music

"Mall Parking Lot" by melunoise, made with Suno.
