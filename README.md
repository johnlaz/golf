# Laz Links: golf simulator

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


## Camera swing (phone or webcam, no PC needed)

Tap **Camera** (or press `C`) to swing with the device camera instead of the mouse or touch. Tap again to go back. It runs entirely in the page, so it works on a phone.

- **Setup:** prop the phone in landscape facing you (front camera, screen toward you) or cast the game to a TV and use the rear camera (**Flip cam**). Stand so your whole swing is in the preview, with a plain background.
- **What it tracks:** a bright coloured marker if you tap one in the preview (neon tape or a wristband on your hand or the club head works best), otherwise the moving arm (**No marker** / motion mode). You can swing a bare arm or a plastic club.
- **Arming:** hold still for a moment until the preview border turns green ("Armed"), then swing. Power comes from swing speed, tempo from backswing:downswing time, and steepness nudges the path.
- **Calibrate:** tap **Calibrate** and take your hardest swing. That speed becomes 100% power. It is remembered on that device.
- **Limits:** a single camera sees speed and tempo well but not face angle, so shot shape is only loosely tied to your swing. Higher frame-rate cameras give a better speed read.

## Controller (Xbox-style, Bluetooth)

Pair the controller with the phone, open Laz Links, press any button (Chrome only shows a pad after a press), then pick **Controller** under "Swing with". The controller also works for club, aim and menus in the other modes.

| Control | Action |
|---|---|
| D-pad / left stick | Menu navigation, aim (stick is analog) |
| LB / RB, D-pad up/down | Previous / next club |
| LT (hold) | Fine aim |
| A | Menu select; hold to charge, release to swing |
| Right stick | Pull down for power, push up to swing (a smooth backswing gives cleaner contact) |
| B | Reset aim |
| Y | Putt line on/off |
| X | Toggle camera swing |
| Start | Scorecard (A / B / Start closes it) |

The controller rumbles on each shot where the browser supports it.

### Camera: hands-free marker (v2.3)

The camera only swings when a colour marker is locked (a neon glove or taped club works best). Prop the phone, then press **Back** on the controller (or tap **Set marker**): a 5 s countdown runs, you hold the glove up inside the yellow box, and the brightest colour in the box becomes the marker. The big light at the top shows the state: red = set marker / marker not visible, yellow = hold still, green = ARMED. **Left-stick click** calibrates (hold still, then swing as hard as you normally do).

**Compact view (v2.4):** in camera mode, `▾` shrinks the camera card to just the preview, and `HUD` (or a right-stick click) hides the club and player panels. The app can now rotate to portrait as well as landscape (reinstall the PWA if your install is still locked to landscape).

**Layouts (v2.5):** separate compact layouts for phone portrait and phone landscape (clubs become a single bottom strip in landscape; single-player hides the player list). The `HUD / ⛶ / ⟳` buttons at the top (landscape: centre, portrait: under the wind) hide the club panel, go fullscreen, and rotate (rotation lock needs fullscreen or the installed app).

**Pin and map (v2.6):** the flag is bigger and brighter, grows with distance, and a thin orange beacon marks the pin from far away. **MAP** (or `M`, or the right trigger on a controller) switches to a bird's-eye view of the hole from your ball to the pin, with a white dot on the ball and a red dot on the pin. Aim and club still work in the map view; tap MAP again, press A / Space, or take any shot to go back.

**Stuck in the trees (v2.7):** trees between the camera and your ball (and around the camera) are hidden, so you can see your ball and the real trees in front of it. A yellow **Unplayable lie (+1)** button appears when your ball is next to a tree (tap twice, or Back on a controller): +1 stroke and the ball is dropped at the nearest clear spot. The aim buttons repeat when held (accelerating), the aim range is now ±120°, an "Aim: N° left/right" chip shows while you aim, and the MAP view draws a gold line along your aim for the club's carry distance.

Fixed: opening the scorecard mid-hole (Tab / controller Start) and pressing Close used to jump to the next hole after the first hole was done.

## Ball visibility, trail colours, golfer (v2.8)
- Rolling ball gets a bigger body, a warm halo and a pulsing cyan ring that scale with camera distance, plus a cyan roll trail on the ground.
- Flight trail is coloured by ball speed: hot pink when slow, orange-gold on fast drives.
- Golfer: sunglasses, hair, cap strap and vents, collar, back pockets, laces and cleats, wrist watch.

## Camera tracking (v2.9)
- Mid-swing the marker is coasted on its last velocity for up to 0.3 s when it smears or hides, so a fast backswing no longer drops the lock.
- Colour match loosens while the marker moves fast (blur washes colour out).
- Asks for 60 fps and a short manual exposure where the phone allows it; reverts if the picture gets too dark.
