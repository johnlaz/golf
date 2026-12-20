# LAZLAB Links: golf simulator

A 3D golf simulator that runs in the browser (Three.js). Nine holes (play 3, 6 or 9), 1 to 4 players taking turns, 10 clubs plus a putter, wind, bunkers, water, trees and rolling greens.

Open `index.html` from a web server (GitHub Pages works). Nothing to install.

## Playing

- **Swing (mouse or touch):** press, drag **down** to take the club back (farther = more power), then flick **up** through the start line. A smooth backswing and a quicker downswing gives clean contact. Sideways drift hooks or slices.
- **Keys:** up/down club, left/right aim (Shift for fine), hold Space and release to swing, `P` putt line on/off, Tab scorecard.
- **Putting:** same gesture. Before you putt, the green read shows distance, slope and the break for a dead-aim putt at the right pace. A dotted line previews the roll while you swing. The cup is real: slow, centred putts drop, fast or off-centre ones lip out.

## How it is built

| File | Job |
| --- | --- |
| `js/physics.js` | Ball flight (drag, Magnus lift, spin decay, wind), bounce and roll per surface, club table. No dependencies, so it can be tested in node. |
| `js/course.js` | The two holes: terrain height, surfaces, trees and tree collisions. |
| `js/scene.js` | Everything you see: sky, terrain, green, water, trees, grass tufts, flag. |
| `js/golfer.js` | Golfer figure with two-bone arm IK, driven by one swing-phase number. |
| `js/game.js` | Turns, scoring, input, cameras, HUD. |

## Plugging in a real swing tracker (next step)

Everything funnels into `fireShot({ speedMph, path, face, quality })`. Open the page with `?tracker=ws://localhost:8765` and send JSON messages from your tracker program:

```json
{ "type": "swing", "speedMph": 92.4, "path": 1.8, "face": -0.6, "quality": 0.93 }
{ "type": "club", "index": 5 }
```

- `speedMph`: clubhead speed at impact.
- `path`: swing path in degrees, positive = toward the right of the aim line.
- `face`: clubface angle at impact in degrees, positive = open (pointing right).
- `quality`: 0..1 contact quality (1 = centre of the face).

Ball speed, launch, spin and curve are derived from those, per club, in `physics.js`.
