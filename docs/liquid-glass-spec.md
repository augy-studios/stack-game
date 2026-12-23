# Liquid glass (portable)

Glass panels that behave like a liquid: they bend the picture behind them
through a rounded edge, catch the light, ripple when touched, swell where a
ripple meets the rim, and melt into each other where they come close. It is
the look recent mobile systems call liquid glass, drawn with real refraction
and a real fluid simulation, in every browser with WebGL2.

Drop it into any site that already has frosted "glassmorphism" panels. Two
files, no dependencies, no build step. The markup stays as it is, and the CSS
glass a site has now becomes the fallback.

## 1. What it is, and what it is not

Frosted glass is one line of CSS: `backdrop-filter: blur()`. It softens what is
behind a panel. It cannot bend it, so it reads as a sheet of plastic film.
Liquid glass needs four things CSS cannot give:

| | What the eye sees | How it is done here |
| --- | --- | --- |
| **Refraction** | The picture is squeezed and flipped inside the rim, clear at the edge and calm in the middle | Snell's law through a squircle-shaped bezel, with slight colour fringing |
| **Light** | A thin bright line on the sides facing the light and away from it | A rim light from the bezel's own slope |
| **Liquid** | Ripples that spread, bounce off the panel's edges and make them bulge | A shallow water simulation whose walls are the panels |
| **Cohesion** | Neighbours that stretch towards each other and join | Each panel is a distance field, joined with a smooth minimum |

**Text never bends.** The canvas draws the glass alone. Labels, icons and
controls are ordinary DOM on top, so they stay sharp, selectable and readable
by a screen reader.

### The one real requirement

The glass can only bend a picture it can read. That means **something you can
hand to WebGL**: a canvas, a video, or an image that covers the viewport. No
browser lets a page read its own rendered DOM.

| What is behind the glass | Use |
| --- | --- |
| A game, map, visualiser or 3D scene on a canvas | That canvas. Section 5.1 |
| A video or a photo, full screen | It, drawn to a canvas the way it is fitted. Section 5.2 |
| A flat colour, a gradient or CSS blobs | The same background painted on a canvas. Section 5.2 |
| Scrolling text and cards, under a sticky bar | **Not this.** The glass would paint over them. Keep `backdrop-filter` there |

A page can mix them: liquid for panels over the wallpaper, frosted for a bar
that content scrolls under.

## 2. How a frame is made

1. The page draws its picture. In the same task, the glass copies it to a
   texture and builds its mipmaps, which is where the frost comes from.
2. Each glass element's box, corner radii, opacity and tint are read from the
   DOM. Whatever moves an element (a transition, a scroll, a layout change)
   moves its glass, with nothing to keep in step by hand.
3. While something has stirred it lately, the fluid takes up to four fixed
   steps of 1/120 s.
4. Each merge group is drawn as one quad, its shapes joined into one surface.

### The fluid

A height field and a flow, in two half-float textures on a grid of 5 px cells:

```text
flow    v  = v carried along by v  -  c * slope of h  +  pushes
height  h  = (h  -  c * (1 + h) * divergence of v) * damping
```

- It is a **staggered grid**: flow lives on the faces between cells. Without
  that, the height breaks into a checkerboard.
- A face is open only when the cells on both sides are inside a shape, so
  **every panel is a basin** and waves bounce off its rim. Where two panels
  melt together the liquid runs between them.
- A wave crosses half a cell a step. Past about 0.7 the simulation explodes.
- It is pushed by a pointer moving over the glass, by a press and its release,
  and by the panel itself: one that speeds up or stops leaves its liquid
  sloshing.
- It stops 3.5 seconds after the last push and gives its memory back.

Its slope tilts the glass, so ripples bend the picture. Its height moves the
rim in or out by up to 3 px. Its curve brightens and darkens, as sunlight does
on the floor of a pool.

### The bezel

The surface rises from the rim along `(1 - (1 - x)^4)^(1/4)`, `x` going from 0
at the rim to 1 at the bezel's inner edge. That is steep at the rim and meets
the flat middle with no visible line, where a circle's arc leaves one. The
bezel's width follows the corner radius, from 10 to 24 px, and is never more
than half the shape.

Frost and tint both fade towards the rim. The middle is calm enough to read
on; the rim is clear enough to see the bend.

## 3. The files

| File | What it is |
| --- | --- |
| `liquid-glass.js` | The renderer, section 9. Copy it unchanged. |
| `liquid-glass.css` | What it needs of the page, section 8. Copy it unchanged. |
| A few lines of your own | Which elements are glass, how they stack, what is behind them. Sections 4 to 6. |

## 4. Fitting it to a site

1. **List the glass.** Search the CSS for `backdrop-filter`. Each hit is a
   candidate. Leave out anything that content scrolls under.
2. **Leave its CSS alone.** It is what shows before the first frame and
   wherever the liquid cannot run. While the liquid draws, the stylesheet
   blanks each element's background, border, shadow and `backdrop-filter`.
3. **Do not put glass on glass.** Buttons, fields and chips inside a panel keep
   their ordinary fills. Glass is for what floats over the picture.
4. **Give each kind a tint and a frost** (section 6).
5. **Check the stacking** (section 5.3).
6. If the site has a service worker, **add both files to its precache list**
   and bump its version.

## 5. Wiring

### 5.1 A page that draws every frame

```js
import { createLiquidGlass } from "./liquid-glass.js";

const glass = createLiquidGlass({
  source: () => sceneCanvas,
  layers: [{ host: "body", z: 1, select: ".panel, .toolbar button, .score" }],
  merge: [".toolbar"],
});

function frame(now) {
  drawScene();
  glass.frame(now); // straight after, in the same task
  requestAnimationFrame(frame);
}
```

**`glass.frame()` must follow the drawing in the same task.** A WebGL canvas's
picture is thrown away once the task ends, unless it was made with
`preserveDrawingBuffer`, which costs speed. Called any later, the glass bends
black.

### 5.2 A page with a still background

Paint the background on a fixed canvas, let the module run its own loop, and
set `live: false` so nothing is drawn while nothing moves:

```js
const canvas = document.querySelector("#backdrop"); // fixed, inset 0, z-index 0
const ctx = canvas.getContext("2d");

function paint() {
  const w = (canvas.width = innerWidth * devicePixelRatio);
  const h = (canvas.height = innerHeight * devicePixelRatio);
  const sky = ctx.createLinearGradient(0, 0, w, h);
  sky.addColorStop(0, "#ffd6e8");
  sky.addColorStop(1, "#c9e4ff");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  // For a photo fitted like object-fit: cover, drawImage it here.
}

const glass = createLiquidGlass({ source: () => canvas, live: false });
glass.start();

paint();
addEventListener("resize", () => { paint(); glass.invalidate(); });
```

Call `glass.invalidate()` whenever the picture changes, a theme switch
included. For a video, leave `live` as it is.

- A flat background has nothing to bend. Give it some shape: soft blobs, a
  photo, a pattern.
- An image or video from another origin needs CORS headers and
  `crossorigin="anonymous"`. Without them the browser refuses to let WebGL read
  it, and the module turns itself off.
- The source is stretched to the viewport, top left to bottom right. Anything
  fitted another way has to be drawn to a canvas that way first.

### 5.3 Stacking, and layers

The glass is one canvas, so everything on it sits at one depth:

```text
z 0    the picture
z 1    the glass canvas
z 2+   the glass elements, now see-through, with their text
```

**Every glass element must stack above the canvas.** One with no `z-index` ends
up under its own glass and its label vanishes.

Something that opens *over* other glass, such as a dialog or a chat window,
needs a layer of its own. Otherwise the text of the panel below shows through:

```js
layers: [
  { host: "body", z: 1, select: ".panel, .toolbar button" },
  { host: "#settings-backdrop", z: -1, select: ".dialog", blocks: true },
]
```

- `host` is the element the layer's canvas goes in. For a dialog, use its own
  full-screen backdrop. With `z: -1` the canvas lands over the backdrop's
  dimming and under the dialog, and fades in and out with the backdrop.
- The host must be a stacking context that covers the viewport (`position:
  fixed; inset: 0` and a `z-index`), with **no transform or filter**, or the
  canvas inside it is placed wrongly.
- `blocks: true` stops pointers from rippling the glass underneath.
- Upper glass bends the glass below it, though not that glass's text, which it
  covers cleanly.
- List layers bottom to top. One with nothing showing costs nothing.

### 5.4 Merging

Name a container in `merge` and the glass inside it becomes one surface.
Shapes closer than half of `mergeDistance` join, and a little further apart
they lean towards each other. The default of 14 suits an 8 px gap: apart at
rest, touching when a pressed one swells.

The best use is motion. A menu whose items slide back into its button on
closing will pour into it, from ordinary CSS transforms:

```css
.liquid-glass .menu.closed > * {
  translate: 0 calc(var(--i) * -52px);
  scale: 0.85;
  opacity: 0;
  transition: translate 0.34s, scale 0.34s, opacity 0.27s;
}
```

One group holds up to 12 shapes, and one layer's fluid up to 32.

### 5.5 Options and methods

| Option | Default | What it does |
| --- | --- | --- |
| `source` | none | Returns the canvas, video or image behind the glass, or `null` to skip a frame |
| `layers` | one, on `body`, for `[data-glass]` | Section 5.3 |
| `merge` | `[]` | Selectors of containers whose glass melts together |
| `mergeDistance` | `14` | How far apart shapes start to reach for each other, px |
| `cell` | `5` | The fluid's grid, px. Smaller is finer, slower to cross, and dearer |
| `maxDpr` | `2` | The sharpest the glass is drawn |
| `light` | `[-0.55, -0.83]` | Towards the light, y down. The default is up and to the left |
| `live` | `true` | `false` draws only when something changes |
| `governor` | `true` | Steps down on a slow device, section 7 |
| `onChange` | none | Called with `true` or `false` as the liquid starts or stops |

| Method | What it does |
| --- | --- |
| `frame(now)` | Draws one frame |
| `start()` | Runs its own loop instead |
| `invalidate()` | With `live: false`, says the picture changed |
| `splash(x, y, power, radius)` | Drops something on the glass, in viewport px. `power` runs from -1 to 1. Good for a score going up or a message arriving |
| `setEnabled(on)` | For a quality or battery setting |
| `active` | Whether it is drawing now |
| `destroy()` | Removes everything it added |

## 6. Tint, frost and reading

Two registered custom properties, set on the glass element:

| Property | Type | Default | |
| --- | --- | --- | --- |
| `--lg-tint` | colour | transparent | Laid over the bent picture, full strength in the middle and 30% at the rim |
| `--lg-frost` | number | 3 | Blur in the middle, px |

Starting points, with `--bg` as the page colour:

```css
/* Icons and short labels: mostly clear. Light mode often needs about 45%. */
.toolbar button { --lg-tint: color-mix(in srgb, var(--bg) 26%, transparent); }

/* Numbers and chips. */
.score { --lg-tint: color-mix(in srgb, var(--bg) 52%, transparent); --lg-frost: 5; }

/* Anything with sentences in it. */
.panel, .dialog { --lg-tint: color-mix(in srgb, var(--bg) 68%, transparent); --lg-frost: 14; }

/* The one button that matters. */
.primary { --lg-tint: color-mix(in srgb, var(--brand) 66%, transparent); }
```

**Reading comes first.** Glass over a moving picture has no fixed contrast, so
measure against the brightest and the darkest thing that can pass behind it.
Aim for 4.5:1 on text and 3:1 on icons. If it falls short, raise the tint. More
frost evens the background out but does not change how light it is.

- Keep a panel's padding at least as wide as its bezel (up to 24 px), so no
  text sits where the picture bends.
- In dark mode set `color-scheme: dark` on the root. The shadow deepens to
  match.
- Colours must resolve to sRGB, which hex, `rgb()`, `hsl()` and `color-mix(in
  srgb, ...)` all do.

## 7. When it steps aside

`<html>` has the class `liquid-glass` only while the liquid is drawing.
Everything else falls back to the CSS glass the site already had:

| When | What happens |
| --- | --- |
| No WebGL2, or no `@property` | Never starts |
| `prefers-reduced-transparency`, or forced colours | Off, and back on if it changes |
| `prefers-reduced-motion` | The glass stays. No ripples, no swelling |
| No half-float render targets | The glass stays, without the fluid |
| About 2 s under 25 frames a second | Fewer pixels and no fringing. If it is still slow, off until the page reloads |
| The GPU drops the context | Off, then rebuilt if the browser restores it |
| A shader fails, or the source cannot be read | Off, with one warning in the console |

Offer it as part of an existing quality setting where there is one. A "low"
setting should call `setEnabled(false)`.

### What it costs

Per frame: one copy of the source, one set of mipmaps, and one quad per group,
which pays only for the pixels it covers. The fluid adds two small passes a
step, only while it is moving. Reading the boxes takes a fraction of a
millisecond, every frame while something moves and every twentieth otherwise.
An open upper layer costs a second pass over the picture.

To spend less, in this order: lower `maxDpr` to 1.5, make fewer things glass,
raise `cell` to 7.

## 8. liquid-glass.css

```css
/* Liquid glass, for liquid-glass.js. It waits for the liquid-glass class, so
   a page's plain CSS glass shows until the liquid draws, and wherever it
   cannot. Each element's own --lg-tint and --lg-frost go in the page's CSS. */

@property --lg-tint {
  syntax: "<color>";
  inherits: false;
  initial-value: transparent;
}
/* How frosted the middle is, in CSS px of blur. */
@property --lg-frost {
  syntax: "<number>";
  inherits: false;
  initial-value: 3;
}

.lg-canvas {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

/* The canvas draws all of this now. */
.liquid-glass [data-lg] {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
}
```

## 9. liquid-glass.js

```js
// Liquid glass: panels drawn as a real refracting liquid, in WebGL2, with no
// dependencies. The markup and the text stay ordinary DOM; this draws only
// the glass under them.
//
//   source     the picture behind the glass (a canvas, video or image that
//              covers the viewport) is copied in every frame
//   shapes     each glass element's box is read from the DOM and becomes a
//              signed distance field; neighbours in a merge group melt
//              together where they come close
//   fluid      a shallow water simulation runs inside the shapes. Their
//              edges are its walls. Pointers, presses and moving panels
//              push it, and its waves bend the light and swell the edges
//   optics     Snell refraction through a rounded bezel, colour fringing,
//              frost, a rim light and a soft shadow
//
// While it draws, <html> has the class "liquid-glass" and each element it
// draws has data-lg. Without WebGL2, or when it is turned off, neither is
// true and the page's own CSS glass shows instead.

const MAX_SHAPES = 12; // in one merge group
const MAX_ALL = 32; // in one layer's fluid
const MAX_SPLATS = 6;

const STEP = 1 / 120; // seconds of fluid per step
const MAX_STEPS = 4;
const COURANT = 0.5; // cells a wave crosses per step; under 0.7 to be stable
const CALM_MS = 3500; // the fluid stops this long after the last push
const PAD = 44; // room round a shape for its shadow, CSS px

const DEFAULTS = {
  source: () => null,
  // Bottom to top: { host, select, z, blocks }. The first is the page's own
  // layer. blocks: true keeps pointers off the layers under it, for modals.
  layers: [{ host: "body", select: "[data-glass]", z: 1 }],
  merge: [], // containers whose glass melts together
  mergeDistance: 14, // CSS px; shapes closer than half of this join up
  cell: 5, // fluid cell, CSS px
  maxDpr: 2,
  light: [-0.55, -0.83], // towards the light, y down
  live: true, // the source changes every frame
  governor: true, // step down, then off, on a slow device
  onChange: () => {},
};

/* ---- shaders ---- */

const VERT = `#version 300 es
uniform vec4 uBounds;
uniform vec2 uView;
uniform float uFlip;
out vec2 vP;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vP = mix(uBounds.xy, uBounds.zw, c);
  vec2 n = vP / uView * 2.0 - 1.0;
  gl_Position = vec4(n.x, n.y * uFlip, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
in vec2 vP;
out vec4 o;
uniform vec2 uView;
`;

// Distance to a box with four corner radii: tl, tr, br, bl.
const SDF = `
float box(vec2 p, vec2 h, vec4 r4) {
  float r = p.x > 0.0 ? (p.y > 0.0 ? r4.z : r4.y) : (p.y > 0.0 ? r4.w : r4.x);
  vec2 q = abs(p) - h + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}`;

const COPY = `${HEAD}
uniform sampler2D uTex;
void main() { o = vec4(texture(uTex, vP / uView).rgb, 1.0); }`;

// Where the liquid may be (r), and the push its container gives it (gb).
const MASK = `${HEAD}${SDF}
uniform int uN;
uniform vec4 uRect[${MAX_ALL}];
uniform vec4 uRad[${MAX_ALL}];
uniform vec4 uPush[${MAX_ALL}];
uniform float uCell;
void main() {
  float d = 1e5;
  vec2 push = vec2(0.0);
  for (int i = 0; i < uN; i++) {
    float e = box(vP - uRect[i].xy, uRect[i].zw, uRad[i]);
    if (e < d) { d = e; push = uPush[i].xy; }
  }
  float inside = clamp(0.5 - d / uCell, 0.0, 1.0);
  o = vec4(inside, push * inside, 1.0);
}`;

// Shallow water on a staggered grid: x is height, y and z the flow through
// each cell's right and bottom faces, as shares of the wave speed.
const FLOW = `${HEAD}
uniform sampler2D uState;
uniform sampler2D uMask;
uniform int uN;
uniform vec4 uSplat[${MAX_SPLATS}];
uniform vec2 uKick[${MAX_SPLATS}];
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 top = textureSize(uState, 0) - 1;
  vec2 size = vec2(top + 1);
  ivec2 r = min(at + ivec2(1, 0), top), b = min(at + ivec2(0, 1), top);
  ivec2 l = max(at - ivec2(1, 0), ivec2(0)), t = max(at - ivec2(0, 1), ivec2(0));
  vec4 here = texelFetch(uState, at, 0);
  // Carried along by its own flow.
  vec2 back = (gl_FragCoord.xy - here.yz * ${COURANT.toFixed(2)}) / size;
  vec3 s = texture(uState, back).xyz;
  vec2 around = 0.25 * (texelFetch(uState, r, 0).yz + texelFetch(uState, l, 0).yz
    + texelFetch(uState, b, 0).yz + texelFetch(uState, t, 0).yz);
  vec2 v = mix(s.yz, around, 0.03);
  v -= ${COURANT.toFixed(2)} * vec2(texelFetch(uState, r, 0).x, texelFetch(uState, b, 0).x)
    - ${COURANT.toFixed(2)} * here.x;
  vec3 m = texelFetch(uMask, at, 0).xyz;
  v += m.yz;
  float h = s.x;
  for (int i = 0; i < uN; i++) {
    vec2 q = vP - uSplat[i].xy;
    float g = exp(-dot(q, q) / (uSplat[i].z * uSplat[i].z));
    h += uSplat[i].w * g;
    v += uKick[i] * g;
  }
  // The shapes' edges are walls.
  v *= min(vec2(texelFetch(uMask, r, 0).x, texelFetch(uMask, b, 0).x), m.x);
  o = vec4(clamp(h, -1.0, 1.0), clamp(v, -1.0, 1.0), 1.0);
}`;

const HEIGHT = `${HEAD}
uniform sampler2D uState;
uniform sampler2D uMask;
uniform float uKeep;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 top = textureSize(uState, 0) - 1;
  ivec2 r = min(at + ivec2(1, 0), top), b = min(at + ivec2(0, 1), top);
  ivec2 l = max(at - ivec2(1, 0), ivec2(0)), t = max(at - ivec2(0, 1), ivec2(0));
  vec4 s = texelFetch(uState, at, 0);
  vec4 sl = texelFetch(uState, l, 0), st = texelFetch(uState, t, 0);
  float div = s.y - (l.x == at.x ? 0.0 : sl.y) + s.z - (t.y == at.y ? 0.0 : st.z);
  float h = (s.x - ${COURANT.toFixed(2)} * (1.0 + s.x) * div) * uKeep;
  // Outside, the height next door, so the rim sees no false cliff.
  float m = texelFetch(uMask, at, 0).x;
  float beside = 0.25 * (sl.x + st.x + texelFetch(uState, r, 0).x + texelFetch(uState, b, 0).x);
  o = vec4(mix(beside, h, step(0.5, m)), s.yz * uKeep, 1.0);
}`;

const GLASS = `${HEAD}${SDF}
uniform sampler2D uBack;
uniform sampler2D uState;
uniform float uFluid;
uniform float uPx;
uniform float uScale;
uniform int uN;
uniform vec4 uRect[${MAX_SHAPES}];
uniform vec4 uRad[${MAX_SHAPES}];
uniform vec4 uTint[${MAX_SHAPES}];
uniform vec4 uFx[${MAX_SHAPES}]; // alpha, bezel, frost, unused
uniform float uMerge;
uniform vec2 uLight;
uniform vec3 uTouch;
uniform float uFringe;
uniform float uShade;

struct Mat { vec4 tint; vec4 fx; };

float map(vec2 p, out Mat m) {
  float d = 1e5;
  m = Mat(uTint[0], uFx[0]);
  for (int i = 0; i < uN; i++) {
    float e = box(p - uRect[i].xy, uRect[i].zw, uRad[i]);
    float k = max(uMerge, 0.001);
    float t = clamp(0.5 + 0.5 * (d - e) / k, 0.0, 1.0);
    m.tint = mix(m.tint, uTint[i], t);
    m.fx = mix(m.fx, uFx[i], t);
    d = mix(d, e, t) - k * t * (1.0 - t);
  }
  return d;
}
float dist(vec2 p) { Mat m; return map(p, m); }

// Four taps of a cubic B-spline: smooth where plain filtering shows a grid.
vec4 cubic(sampler2D s, vec2 uv, vec2 size, float lod) {
  vec2 x = uv * size - 0.5, f = fract(x);
  x -= f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (x - 0.5 + w1 / g0) / size, b = (x + 1.5 + w3 / g1) / size;
  return g0.y * (g0.x * textureLod(s, a, lod) + g1.x * textureLod(s, vec2(b.x, a.y), lod))
    + g1.y * (g0.x * textureLod(s, vec2(a.x, b.y), lod) + g1.x * textureLod(s, b, lod));
}
float height(vec2 p) {
  return cubic(uState, p / uView, vec2(textureSize(uState, 0)), 0.0).x;
}
vec3 behind(vec2 p, float blur) {
  float lod = max(log2(max(blur * uScale, 1.0)), 0.0);
  vec2 uv = clamp(p / uView, 0.001, 0.999);
  if (lod < 0.05) return textureLod(uBack, uv, 0.0).rgb;
  // Whole levels, mixed: a grid sized between two of them would crawl.
  int lo = int(lod);
  vec3 a = cubic(uBack, uv, vec2(textureSize(uBack, lo)), float(lo)).rgb;
  vec3 b = cubic(uBack, uv, vec2(textureSize(uBack, lo + 1)), float(lo + 1)).rgb;
  return mix(a, b, fract(lod));
}

void main() {
  vec2 p = vP;
  Mat m;
  float d = map(p, m);

  // The liquid's surface here: height, slope, and how it curves.
  float h = 0.0, curve = 0.0;
  vec2 wave = vec2(0.0);
  if (uFluid > 0.0 && d < 10.0) {
    const float e = 3.0;
    float c = height(p), l = height(p - vec2(e, 0.0)), r = height(p + vec2(e, 0.0));
    float t = height(p - vec2(0.0, e)), b = height(p + vec2(0.0, e));
    h = c * uFluid;
    wave = vec2(r - l, b - t) / (2.0 * e) * uFluid;
    curve = (l + r + t + b - 4.0 * c) * uFluid;
  }
  d -= clamp(h * 22.0, -3.0, 3.0);

  float cover = clamp(0.5 - d * uPx, 0.0, 1.0) * m.fx.x;

  // The shadow it drops, outside its own edge only.
  float shadow = 0.0;
  if (cover < 1.0) {
    float s = dist(p - vec2(0.0, 7.0));
    shadow = (1.0 - smoothstep(-14.0, 26.0, s)) * uShade;
    shadow += exp(-max(d, 0.0) * 0.55) * uShade * 0.35;
    shadow *= m.fx.x;
  }
  if (cover <= 0.0) { o = vec4(0.0, 0.0, 0.0, shadow); return; }

  // The bezel: a squircle's profile, steep at the rim and flat inside.
  float bezel = max(m.fx.y, 1.0);
  float x = clamp(-d / bezel, 0.0, 1.0);
  vec2 g = vec2(0.0);
  float slope = 0.0, rise = 1.0;
  if (x < 1.0) {
    g = vec2(dist(p + vec2(0.7, 0.0)) - dist(p - vec2(0.7, 0.0)),
             dist(p + vec2(0.0, 0.7)) - dist(p - vec2(0.0, 0.7)));
    g /= max(length(g), 1e-4);
    float q = 1.0 - x, q4 = max(1.0 - q * q * q * q, 1e-3);
    rise = sqrt(sqrt(q4));
    slope = min(q * q * q / (rise * rise * rise), 3.5);
  }

  // Snell's law through that surface, then down through the glass.
  vec3 n = normalize(vec3(g * slope - wave * 30.0, 1.0));
  vec3 ray = refract(vec3(0.0, 0.0, -1.0), n, 1.0 / 1.5);
  vec2 bend = ray.xy / -ray.z * bezel * (1.1 + rise);
  float blur = m.fx.z * mix(0.12, 1.0, smoothstep(0.0, 0.9, x));
  vec3 col;
  float far = length(bend);
  if (uFringe > 0.0 && far > 0.6) {
    col = vec3(behind(p + bend * (1.0 - uFringe), blur).r, behind(p + bend, blur).g,
               behind(p + bend * (1.0 + uFringe), blur).b);
  } else {
    col = behind(p + bend, blur);
  }
  col = max(mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.3), 0.0);

  // Tinted in the middle, where text sits, and clearer towards the rim.
  float tint = m.tint.a * mix(0.3, 1.0, smoothstep(0.0, 0.75, x));
  col = mix(col, m.tint.rgb, tint);

  // Light: a sheen on the bezel, a thin bright rim on the sides facing the
  // light and away from it, and the waves' own glints and caustics.
  float face = dot(g, uLight);
  float soft = 1.0 - 0.65 * m.tint.a;
  col += (1.0 - x) * (1.0 - x) * (max(face, 0.0) * 0.16 - max(-face, 0.0) * 0.07);
  float rim = exp(-pow((d + 0.9) / 0.85, 2.0));
  col += rim * (0.16 + 0.75 * face * face * (face > 0.0 ? 1.0 : 0.6));
  float glint = dot(wave, -uLight) * 34.0;
  col += (pow(clamp(glint, 0.0, 1.0), 2.0) * 0.55 - clamp(-glint, 0.0, 1.0) * 0.1) * soft;
  col += clamp(-curve * 2.4, -0.1, 0.25) * soft;

  // Lit from inside where it is pressed.
  vec2 away = p - uTouch.xy;
  col += exp(-dot(away, away) / 2600.0) * uTouch.z * 0.24 * soft;

  col = clamp(col, 0.0, 1.0);
  o = vec4(col * cover, cover + shadow * (1.0 - cover));
}`;

/* ---- small helpers ---- */

function program(gl, frag) {
  const p = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(`liquid glass shader: ${gl.getShaderInfoLog(s)}`);
    }
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`liquid glass program: ${gl.getProgramInfoLog(p)}`);
  }
  const at = {};
  const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) ?? 0;
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(p, i).name;
    at[name.replace("[0]", "")] = gl.getUniformLocation(p, name);
  }
  return { p, at };
}

function texture(gl, w, h, format, filter, levels = 1) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, levels, format, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fbo, w, h };
}

function free(gl, t) {
  if (!t) return;
  gl.deleteTexture(t.tex);
  gl.deleteFramebuffer(t.fbo);
}

// A computed colour, as "rgba(...)" or "color(srgb ...)", to 0..1.
function colour(text) {
  const n = text.match(/-?[\d.]+(?:e-?\d+)?%?/g)?.map((v) => (v.endsWith("%") ? parseFloat(v) / 100 : parseFloat(v)));
  if (!n || n.length < 3) return [0, 0, 0, 0];
  const by = text.startsWith("rgb") ? 255 : 1;
  return [n[0] / by, n[1] / by, n[2] / by, n[3] ?? 1];
}

function corner(text, w, h) {
  const v = parseFloat(text) || 0;
  return Math.min(text.includes("%") ? (v / 100) * Math.min(w, h) : v, Math.min(w, h) / 2);
}

const match = (query) => (typeof matchMedia === "function" ? matchMedia(query) : { matches: false });

/* ---- the glass ---- */

export function createLiquidGlass(options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const root = document.documentElement;
  const clearer = [match("(prefers-reduced-transparency: reduce)"), match("(forced-colors: active)")];
  const still = match("(prefers-reduced-motion: reduce)");

  const canvas = document.createElement("canvas");
  canvas.className = "lg-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", {
    alpha: true, antialias: false, depth: false, stencil: false, powerPreference: "high-performance",
  });

  let wanted = true; // what the page asked for
  let broken = !gl || !("CSSPropertyRule" in window);
  let active = false;
  let tools = null; // programs and textures
  let level = 0; // how far the governor has stepped down
  let W = 1, H = 1, dpr = 1;
  let last = 0, slow = 0, slowFor = 0, loop = 0;
  let rescan = true, dirty = true, busyUntil = 0, sinceMeasure = 0;
  const touch = { x: 0, y: 0, power: 0, target: 0 };
  let pressed = null;

  const layers = opt.layers.map((spec, i) => ({
    ...spec,
    host: typeof spec.host === "string" ? document.querySelector(spec.host) : spec.host,
    canvas: i === 0 ? canvas : null,
    items: new Map(), // element to its shape
    shapes: [], // the ones showing
    sim: null,
    splats: [],
    calmAt: 0,
    debt: 0,
  })).filter((l) => l.host);

  /* -- reading the page -- */

  // Everything a shape's look depends on is read from live styles.
  function adopt(el, layer) {
    const chain = [];
    for (let e = el; e && e !== layer.host && e !== document.body; e = e.parentElement) chain.push(getComputedStyle(e));
    const box = opt.merge.map((q) => el.closest(q)).find(Boolean) ?? el;
    return {
      el, chain, css: chain[0], group: box, press: 0, pressV: 0, seen: false,
      control: el.matches("button, a, [role=button]"),
      x: 0, y: 0, w: 0, h: 0, vx: 0, vy: 0, ax: 0, ay: 0, alpha: 1, radii: [0, 0, 0, 0], tint: [0, 0, 0, 0], frost: 0,
    };
  }

  function scan() {
    rescan = false;
    for (const layer of layers) {
      const found = new Set(layer.host.querySelectorAll(layer.select));
      for (const el of layer.items.keys()) {
        if (found.has(el)) continue;
        layer.items.delete(el);
        sizes.unobserve(el);
        el.removeAttribute("data-lg");
      }
      for (const el of found) {
        if (layer.items.has(el)) continue;
        layer.items.set(el, adopt(el, layer));
        sizes.observe(el);
        if (active) el.setAttribute("data-lg", "");
      }
    }
  }

  function measure(dt) {
    let moved = false;
    for (const layer of layers) {
      layer.shapes = [];
      for (const s of layer.items.values()) {
        const r = s.el.getBoundingClientRect();
        const gone = r.width < 1 || r.height < 1 || s.css.visibility === "hidden";
        let alpha = gone ? 0 : 1;
        for (const css of gone ? [] : s.chain) alpha *= Number(css.opacity);
        if (alpha < 0.01) {
          moved ||= s.seen;
          s.seen = false;
          continue;
        }
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const vx = s.seen ? x - s.x : 0, vy = s.seen ? y - s.y : 0;
        if (!s.seen || vx || vy || r.width !== s.w || r.height !== s.h || alpha !== s.alpha) moved = true;
        // A container that speeds up leaves its liquid behind.
        s.ax = s.vx - vx;
        s.ay = s.vy - vy;
        Object.assign(s, { x, y, w: r.width, h: r.height, vx, vy, alpha, seen: true });
        if (Math.abs(s.ax) + Math.abs(s.ay) > 0.4) wake(layer);
        const c = s.css;
        s.radii = [c.borderTopLeftRadius, c.borderTopRightRadius, c.borderBottomRightRadius, c.borderBottomLeftRadius]
          .map((v) => corner(v, r.width, r.height));
        const look = c.getPropertyValue("--lg-tint");
        if (look !== s.look) {
          s.look = look;
          s.tint = colour(look);
          moved = true;
        }
        s.frost = Number(c.getPropertyValue("--lg-frost")) || 0;
        layer.shapes.push(s);
      }
    }
    // A pressed control swells, and springs back past flat when let go.
    for (const layer of layers) {
      for (const s of layer.shapes) {
        if (!s.control) continue;
        const goal = s === pressed && !still.matches ? 3.5 : 0;
        if (!goal && Math.abs(s.press) < 0.02 && Math.abs(s.pressV) < 0.5) {
          s.press = s.pressV = 0;
          continue;
        }
        const t = Math.min(dt, 1 / 30);
        s.pressV += ((goal - s.press) * 420 - s.pressV * 15) * t;
        s.press += s.pressV * t;
        moved = true;
      }
    }
    return moved;
  }

  /* -- pushing the liquid -- */

  function wake(layer) {
    if (still.matches || !tools?.float) return;
    layer.calmAt = performance.now() + CALM_MS;
  }

  function push(layer, x, y, radius, lift, vx = 0, vy = 0) {
    if (still.matches || !tools?.float) return;
    if (layer.splats.length >= MAX_SPLATS) layer.splats.shift();
    layer.splats.push([x, y, radius, lift, vx, vy]);
    wake(layer);
  }

  function under(x, y) {
    for (let i = layers.length - 1; i >= 0; i--) {
      for (const s of layers[i].shapes) {
        if (Math.abs(x - s.x) <= s.w / 2 && Math.abs(y - s.y) <= s.h / 2) return { layer: layers[i], s };
      }
      if (layers[i].blocks && layers[i].shapes.length) return null;
    }
    return null;
  }

  const onMove = (e) => {
    if (!active) return;
    const hit = under(e.clientX, e.clientY);
    if (pressed || touch.target) Object.assign(touch, { x: e.clientX, y: e.clientY });
    if (!hit) return;
    const limit = (v) => Math.max(-0.35, Math.min(0.35, v * 0.028));
    push(hit.layer, e.clientX, e.clientY, 15, -0.05, limit(e.movementX || 0), limit(e.movementY || 0));
  };
  const onDown = (e) => {
    if (!active) return;
    const hit = under(e.clientX, e.clientY);
    if (!hit) return;
    push(hit.layer, e.clientX, e.clientY, 16, -0.8);
    Object.assign(touch, { x: e.clientX, y: e.clientY, target: 1 });
    if (hit.s.control) pressed = hit.s;
    stir();
  };
  const onUp = () => {
    if (touch.target) {
      const hit = under(touch.x, touch.y);
      if (hit) push(hit.layer, touch.x, touch.y, 16, 0.4);
    }
    touch.target = 0;
    pressed = null;
  };

  /* -- watching for change -- */

  // Boxes are read every frame while something may be moving, and now and
  // then otherwise.
  const stir = () => { busyUntil = performance.now() + 700; };
  const sizes = new ResizeObserver(stir);
  const mutations = new MutationObserver((list) => {
    if (list.some((m) => m.type === "childList" && [...m.addedNodes, ...m.removedNodes].some((n) => n.nodeType === 1 && n !== canvas))) rescan = true;
    stir();
  });
  const events = [
    [window, "pointermove", onMove], [window, "pointerdown", onDown], [window, "pointerup", onUp],
    [window, "pointercancel", onUp], [window, "resize", stir], [window, "scroll", stir],
    [document, "transitionrun", stir], [document, "transitionend", stir], [document, "animationstart", stir],
  ];

  /* -- GPU resources -- */

  function build() {
    // WebGL2 can always filter half floats, but not always draw to them.
    const float = Boolean(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    tools = {
      float,
      copy: program(gl, COPY),
      glass: program(gl, GLASS),
      mask: float && program(gl, MASK),
      flow: float && program(gl, FLOW),
      height: float && program(gl, HEIGHT),
      source: null, sourceW: 0, sourceH: 0,
      back: null,
    };
    layers.forEach((l) => { l.sim = null; });
  }

  function size() {
    const box = canvas.getBoundingClientRect();
    const w = Math.max(1, box.width || innerWidth), h = Math.max(1, box.height || innerHeight);
    const cap = level > 0 ? 1 : opt.maxDpr;
    const ratio = Math.min(window.devicePixelRatio || 1, cap);
    if (w === W && h === H && ratio === dpr && tools.back) return;
    [W, H, dpr] = [w, h, ratio];
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    // The picture behind only needs to be this sharp.
    const scale = Math.min(dpr, 1.5);
    const bw = Math.round(W * scale), bh = Math.round(H * scale);
    free(gl, tools.back);
    tools.back = texture(gl, bw, bh, gl.RGBA8, gl.LINEAR, Math.floor(Math.log2(Math.max(bw, bh))) + 1);
    for (const l of layers) dropSim(l);
    dirty = true;
  }

  function dropSim(layer) {
    if (!layer.sim) return;
    [layer.sim.a, layer.sim.b, layer.sim.mask].forEach((t) => free(gl, t));
    layer.sim = null;
  }

  function draw(tool, target, w, h, set, bounds = [0, 0, W, H]) {
    gl.useProgram(tool.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, w, h);
    gl.uniform2f(tool.at.uView, W, H);
    gl.uniform4fv(tool.at.uBounds, bounds);
    gl.uniform1f(tool.at.uFlip, target ? 1 : -1);
    set(tool.at);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function bind(unit, tex, at) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(at, unit);
  }

  /* -- the fluid -- */

  const box4 = (s) => [s.x, s.y, s.w / 2 + s.press, s.h / 2 + s.press];

  function flow(layer, now, dt) {
    if (now > layer.calmAt) {
      dropSim(layer);
      layer.splats = [];
      return;
    }
    const w = Math.ceil(W / opt.cell), h = Math.ceil(H / opt.cell);
    if (!layer.sim) {
      const make = () => texture(gl, w, h, gl.RGBA16F, gl.LINEAR);
      layer.sim = { a: make(), b: make(), mask: make() };
      layer.debt = STEP;
    }
    const sim = layer.sim;
    layer.debt = Math.min(layer.debt + dt, STEP * MAX_STEPS);
    const steps = Math.floor(layer.debt / STEP);
    if (!steps) return;
    layer.debt -= steps * STEP;

    gl.disable(gl.BLEND);
    const all = layer.shapes.slice(0, MAX_ALL);
    const limit = (v) => Math.max(-0.12, Math.min(0.12, v * 0.02)) / steps;
    draw(tools.mask, sim.mask.fbo, w, h, (at) => {
      gl.uniform1i(at.uN, all.length);
      gl.uniform1f(at.uCell, opt.cell);
      gl.uniform4fv(at.uRect, all.flatMap(box4));
      gl.uniform4fv(at.uRad, all.flatMap((s) => s.radii));
      gl.uniform4fv(at.uPush, all.flatMap((s) => [limit(s.ax), limit(s.ay), 0, 0]));
    });
    for (let i = 0; i < steps; i++) {
      const splats = i === 0 ? layer.splats : [];
      draw(tools.flow, sim.b.fbo, w, h, (at) => {
        bind(0, sim.a.tex, at.uState);
        bind(1, sim.mask.tex, at.uMask);
        gl.uniform1i(at.uN, splats.length);
        if (!splats.length) return;
        gl.uniform4fv(at.uSplat, splats.flatMap((s) => s.slice(0, 4)));
        gl.uniform2fv(at.uKick, splats.flatMap((s) => s.slice(4)));
      });
      draw(tools.height, sim.a.fbo, w, h, (at) => {
        bind(0, sim.b.tex, at.uState);
        bind(1, sim.mask.tex, at.uMask);
        gl.uniform1f(at.uKeep, Math.exp(-STEP * 1.4));
      });
    }
    layer.splats = [];
  }

  /* -- drawing -- */

  function upload(picture) {
    const w = picture.videoWidth || picture.naturalWidth || picture.width;
    const h = picture.videoHeight || picture.naturalHeight || picture.height;
    if (!w || !h) return false;
    gl.activeTexture(gl.TEXTURE0);
    if (tools.sourceW !== w || tools.sourceH !== h) {
      free(gl, tools.source);
      tools.source = texture(gl, w, h, gl.RGBA8, gl.LINEAR);
      tools.sourceW = w;
      tools.sourceH = h;
    }
    gl.bindTexture(gl.TEXTURE_2D, tools.source.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.disable(gl.BLEND);
    draw(tools.copy, tools.back.fbo, tools.back.w, tools.back.h, (at) => bind(0, tools.source.tex, at.uTex));
    mips();
    return true;
  }

  function mips() {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tools.back.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function groups(layer) {
    const by = new Map();
    for (const s of layer.shapes) {
      const list = by.get(s.group) ?? [];
      if (list.length < MAX_SHAPES) by.set(s.group, [...list, s]);
    }
    return by.values();
  }

  function paint(layer, target, w, h) {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const dark = getComputedStyle(root).colorScheme.includes("dark");
    const fluid = layer.sim ? Math.min(1, (layer.calmAt - performance.now()) / 500) : 0;
    const length = Math.hypot(...opt.light) || 1;
    const picture = target ? tools.under.tex : tools.back.tex;
    for (const list of groups(layer)) {
      const bounds = [Infinity, Infinity, -Infinity, -Infinity];
      for (const s of list) {
        bounds[0] = Math.min(bounds[0], s.x - s.w / 2 - PAD);
        bounds[1] = Math.min(bounds[1], s.y - s.h / 2 - PAD);
        bounds[2] = Math.max(bounds[2], s.x + s.w / 2 + PAD);
        bounds[3] = Math.max(bounds[3], s.y + s.h / 2 + PAD);
      }
      draw(tools.glass, target, w, h, (at) => {
        bind(0, picture, at.uBack);
        bind(1, layer.sim ? layer.sim.a.tex : picture, at.uState);
        gl.uniform1f(at.uFluid, Math.max(0, fluid));
        gl.uniform1f(at.uPx, w / W);
        gl.uniform1f(at.uScale, tools.back.w / W);
        gl.uniform1i(at.uN, list.length);
        gl.uniform4fv(at.uRect, list.flatMap(box4));
        gl.uniform4fv(at.uRad, list.flatMap((s) => s.radii.map((r) => r + s.press)));
        gl.uniform4fv(at.uTint, list.flatMap((s) => s.tint));
        gl.uniform4fv(at.uFx, list.flatMap((s) => {
          const half = Math.min(s.w, s.h) / 2;
          return [s.alpha, Math.min(half, Math.max(10, Math.min(24, Math.max(...s.radii)))), s.frost, 0];
        }));
        gl.uniform1f(at.uMerge, list.length > 1 ? opt.mergeDistance : 0);
        gl.uniform2f(at.uLight, opt.light[0] / length, opt.light[1] / length);
        gl.uniform3f(at.uTouch, touch.x, touch.y, touch.power);
        gl.uniform1f(at.uFringe, level > 0 ? 0 : 0.07);
        gl.uniform1f(at.uShade, dark ? 0.34 : 0.17);
      }, bounds);
    }
  }

  // Lower layers are drawn into the picture behind, so upper glass bends
  // them too. A texture cannot be read and drawn at once: they read a copy.
  function bake(layer) {
    const { back } = tools;
    if (tools.under?.w !== back.w || tools.under?.h !== back.h) {
      free(gl, tools.under);
      tools.under = texture(gl, back.w, back.h, gl.RGBA8, gl.LINEAR, Math.floor(Math.log2(Math.max(back.w, back.h))) + 1);
    }
    gl.disable(gl.BLEND);
    draw(tools.copy, tools.under.fbo, back.w, back.h, (at) => bind(0, back.tex, at.uTex));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tools.under.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    paint(layer, back.fbo, back.w, back.h);
    mips();
  }

  function sheet(layer) {
    if (!layer.canvas) {
      layer.canvas = document.createElement("canvas");
      layer.canvas.className = "lg-canvas";
      layer.canvas.setAttribute("aria-hidden", "true");
      layer.canvas.style.zIndex = layer.z ?? -1;
      layer.host.prepend(layer.canvas);
      layer.ink = layer.canvas.getContext("2d");
    }
    if (layer.canvas.width !== canvas.width || layer.canvas.height !== canvas.height) {
      layer.canvas.width = canvas.width;
      layer.canvas.height = canvas.height;
    }
  }

  function clear() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  // Draws one frame. Call it straight after the source is drawn, in the
  // same task: a WebGL source's picture is gone once the task ends.
  function frame(now = performance.now()) {
    const should = wanted && !broken && level < 2 && !clearer.some((q) => q.matches) && !gl.isContextLost();
    if (!should) return void show(false);
    const gap = last ? now - last : 16;
    const dt = Math.min(0.05, gap / 1000);
    last = now;

    try {
      if (!tools) build();
      if (rescan) scan();
      size();
      let moved = false;
      if (now < busyUntil || dirty || pressed || ++sinceMeasure > 20) {
        sinceMeasure = 0;
        moved = measure(dt);
        if (moved) stir();
      }
      touch.power += (touch.target - touch.power) * Math.min(1, dt * 12);
      const lit = touch.power > 0.01;
      const wet = layers.some((l) => now < l.calmAt || l.sim);
      if (active && !opt.live && !moved && !lit && !wet && !dirty) return;

      const picture = opt.source();
      if (!picture || !upload(picture)) return;
      dirty = false;

      for (const l of layers) if (l.shapes.length) flow(l, now, dt);

      const above = layers.slice(1).filter((l) => l.shapes.length);
      if (above.length) {
        // The page's own layer goes last: it is the canvas the others borrow.
        bake(layers[0]);
        above.forEach((l, i) => {
          sheet(l);
          clear();
          paint(l, null, canvas.width, canvas.height);
          l.ink.clearRect(0, 0, l.canvas.width, l.canvas.height);
          l.ink.drawImage(canvas, 0, 0);
          if (i < above.length - 1) bake(l);
        });
        upload(picture);
      }
      clear();
      paint(layers[0], null, canvas.width, canvas.height);

      // An emptied layer gives its memory back.
      for (const l of layers.slice(1)) {
        if (!l.shapes.length && l.canvas?.width) l.canvas.width = l.canvas.height = 0;
      }
      show(true);
      if (opt.governor) govern(gap);
    } catch (cause) {
      console.warn("liquid glass is off:", cause);
      broken = true;
      show(false);
    }
  }

  // Two seconds under about 25 frames a second: fewer pixels first, then
  // back to plain CSS glass.
  function govern(gap) {
    if (gap > 1000) return; // a tab coming back, not a slow frame
    slow += (gap - slow) * 0.05;
    slowFor = slow > 40 ? slowFor + gap : 0;
    if (slowFor < 2000) return;
    level++;
    slow = slowFor = 0;
    dirty = true;
  }

  function show(on) {
    if (on === active) return;
    active = on;
    root.classList.toggle("liquid-glass", on);
    for (const l of layers) {
      for (const el of l.items.keys()) el.toggleAttribute("data-lg", on);
      if (!on && l.canvas) l.canvas.width = l.canvas.height = 0;
    }
    if (!on) W = 0; // sized afresh if it comes back
    opt.onChange(on);
  }

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    tools = null;
    show(false);
  });

  if (!broken) {
    canvas.style.zIndex = layers[0].z ?? 1;
    layers[0].host.prepend(canvas);
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    mutations.observe(root, { attributes: true });
    events.forEach(([on, type, fn]) => on.addEventListener(type, fn, { passive: true }));
  }

  return {
    frame,
    get active() { return active; },
    // For a page with no drawing loop of its own.
    start() {
      const tick = (now) => { frame(now); loop = requestAnimationFrame(tick); };
      loop ||= requestAnimationFrame(tick);
    },
    // The source changed, where live is false.
    invalidate() { dirty = true; },
    setEnabled(on) { wanted = Boolean(on); },
    // A drop landing on the glass at a point: power from -1 to 1.
    splash(x, y, power = 0.5, radius = 14) {
      const hit = active && under(x, y);
      if (hit) push(hit.layer, x, y, radius, power);
    },
    destroy() {
      cancelAnimationFrame(loop);
      events.forEach(([on, type, fn]) => on.removeEventListener(type, fn));
      mutations.disconnect();
      sizes.disconnect();
      wanted = false;
      show(false);
      layers.forEach((l) => l.canvas?.remove());
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
```

## 10. What goes wrong

| What you see | Why |
| --- | --- |
| The glass is black | `frame()` ran in a later task than the drawing. Section 5.1 |
| Labels are missing | The element stacks under the canvas. Section 5.3 |
| The text of a lower panel shows through a dialog | The dialog needs its own layer |
| The picture in the glass is out of step with the page | The source does not cover the viewport, or is fitted another way |
| Content under the glass has vanished | It is DOM, and the glass cannot see DOM. Section 1 |
| It looks like plain blur | Too much frost or tint, or nothing behind it worth bending |
| It turned off by itself | Look for the console's warning, then a cross-origin source, then the governor |
| Two rims, one inside the other | Another rule with `!important` is still drawing a border or a shadow |

Software rendering, in a headless browser or a virtual machine, is slow enough
for the governor to turn the glass off. Set `governor: false` in automated
screenshots.

## 11. Checklist

- [ ] The picture bends inside each rim, and is steady in the middle.
- [ ] A press makes a ring that spreads, bounces off the edges and bulges them.
- [ ] Dragging a pointer across a panel leaves a wake.
- [ ] Grouped controls are separate at rest, and join when they come close.
- [ ] Every label is there, sharp, selectable where it was, and in tab order.
- [ ] Focus outlines still show.
- [ ] A dialog over a panel shows none of the panel's text through it.
- [ ] Text passes contrast over the brightest and the darkest picture, in light
      and dark mode.
- [ ] Reduced motion stops the ripples. Reduced transparency and forced colours
      bring the CSS glass back.
- [ ] With WebGL off, the site looks as it did before.
- [ ] Resizing and rotating keep the glass on its elements.
- [ ] With `live: false`, nothing is drawn while nothing moves.
- [ ] It has been tried on a mid-range phone, not on a desktop alone.
