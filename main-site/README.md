# main-site

What Vercel deploys, served at <https://stack.uwuapps.org>. No build step:
the files are served as they are, and `api/` holds the serverless functions.

| Path | What it is |
| --- | --- |
| `index.html` | The only page. Its `<head>` is the template for any page added later. |
| `404.html`, `404.css` | The shared not-found page. |
| `sw.js` | Service worker: the offline shell, and the update bar's waiting worker. |
| `manifest.json` | PWA manifest. Opens full screen when installed. |
| `RST-main.png`, `RST-192.png`, `RST-512.png`, `favicon.ico` | The app icon. Everything sits inside the circle a launcher crops to, so the 512 doubles as the maskable icon. |
| `css/theme.css` | The uwuapps theme, verbatim from `docs/uwuapps-theme.md`, time-based mode included. |
| `css/liquid-glass.css` | What the liquid glass needs of any page, verbatim from `docs/liquid-glass-spec.md`. |
| `css/style.css` | Layout: the full-bleed game, the score, the sheets and the Edge Tray, and each panel's glass tint and frost. |
| `js/` | ES modules, below. |
| `vendor/three/` | three.js r187, with its licence, vendored so it is precached and the game draws offline. |
| `api/` | The API, below. |
| `images/` | Manifest screenshots, at the sizes `manifest.json` gives. |

## js

Every file here is precached; `scripts/check-precache.mjs` fails if one is
not. The first four are pure, with no DOM, and the API imports them too, so
the browser and the server always agree on a game.

| File | What it does |
| --- | --- |
| `rules.js` | The numbers: sizes, speeds, the water, the difficulties, time limits and scoring. Integers only. |
| `seed.js` | Seeds, and the integer random numbers a game draws from. |
| `sim.js` | The game as data: a seed, the settings and the tap times in, every landing, cut, growth, the water and the score out. |
| `record.js` | A game as it is kept, sent and shared, and the token a long replay link carries. |
| `fall.js` | Cut-off pieces tipping, knocking against wider layers and splashing, worked out once in fixed steps so they fall the same way live and in the replay. |
| `weather.js` | Whether a game rains, and when its thunder rolls and its lightning strikes, from the seed. Pure, like the four above, so a replay has the same weather. |
| `clouds.js` | Draws the cumulus cloud sprites on a canvas, with no imports, so the Unity export draws the same ones. |
| `post.js` | High quality's post-processing: the offscreen multisampled picture and its depth, ambient occlusion, god rays, lens flare, the bloom chain, and the grade, vignette and dither it is finished with. |
| `rain.js` | The rain and the lightning: every drop's streak and its own splash, worked out on the GPU, and the forked bolt. |
| `scene.js` | The three.js world: the gradient sky with its drifting cumulus and cirrus, twinkling stars and night meteors, the cloud sprites, the water, the island, the tower, the slab, the pieces and the perfect rings. |
| `view.js` | Turns a game at a moment into what the scene draws and the speakers play, for the live game and the replay alike. |
| `audio.js` | Every sound. A falling piece's knock, a grown layer's slide, the splash, the water's loop, the rain and the thunder are recordings in `sounds/`; the rest are synthesised with Web Audio. The water's sounds get quieter and duller the further below the top it is. |
| `game.js` | The game screen: the start panel, play, the result, submitting, sharing, and shared replays. |
| `replay.js` | The instant replay's controls. |
| `shot.js` | A saved picture: the caption band along its bottom, and the download. |
| `party.js` | Races on one network, on top of `net.js`. |
| `net.js` | Pairing over PeerJS, from `STUN-p2p-spec.md`, after uwuChess's, with the Cloudflare TURN fallback from `CFTURN-p2p-spec.md`. |
| `qr.js` | QR encoder for the join link, from uwuPromptr, so it works offline. |
| `tray.js` | The Edge Tray. |
| `glass-blobs.js` | Buttons that join, stretch and snap like drops of liquid, verbatim from `docs/liquid-glass-spec.md`. |
| `liquid-glass.js` | The liquid glass renderer, with no imports, verbatim from `docs/liquid-glass-spec.md`. |
| `glass.js` | Which panels here are liquid glass, how they stack, and the scene they bend. |
| `freecam.js` | The replay's free camera: drag, pinch and scroll to look round the tower. |
| `api.js`, `leaderboard.js`, `settings.js` | The API client, and the leaderboard and settings windows, after MRT Station Guesser's. |
| `theme.js`, `icons.js`, `ui.js`, `update-bar.js`, `app.js` | Theme, inline SVG icons, modal and storage helpers, the update bar, and boot. |

## The game

**Playing.** A slab swings back and forth over the tower, along one side and
then the other. Tap, Space or Enter drops it. Whatever hangs over the edge
of the layer below is cut off and falls, knocking against any wider layer on
the way down, and the next slab is only as big as what stayed on. A drop
close enough to dead centre is perfect: it snaps into line, leaves a ring,
and plays a Shepard tone a semitone higher for every perfect in a row, which
keeps rising for as long as the run lasts. From a few perfects in a row, each
perfect also grows the slab back towards full size, on a side the seed
picks. The slab swings faster with every layer.

**Pausing.** A game pauses by itself when its tab is hidden or a window
opens over it. On a touch screen there is also a pause button in the
bottom right corner, in the brand colour, with back and start again
side by side in the bottom left; with a mouse or keyboard the button is
not shown and those two keep a corner each. Tap anywhere to carry on.

**The water** starts below the island and rises for the whole game, slowly
at first and faster all the time. When it is over the top of the tower, the
game is over. It sloshes louder the closer it gets to the layer being built,
and a chip says so.

**Rain.** One game in five starts in the rain, three in five on Hard
(before 3 Nov 2026 22:00 UTC it was one in ten and one in four, and replays
of games played then keep the weather they had). The seed
decides, so a replay or a shared link rains too; the start panel's island
is always dry. Rain brings dark clouds over a grey sky, a dimmer sun and
less glint on the water. Every drop is a faint streak, and every one that
lands has its own tiny splash: a few droplets thrown up and a ring
spreading on the water, riding the waves, or just the droplets where it
lands on the island or the top of the tower (low quality has the rain
but not the splashes). Now and then, about every forty seconds, a light
gust of wind slants the rain for a few seconds and dies away; it makes no
sound. The rain's recording
(`sounds/Rain.mp3`) loops quietly under everything, well below the
waves, and thunder rolls in from far off now and then, about once a
minute, low and dull. On Hard the rain is a storm: heavier, darker, and
lightning strikes out over the sea every ten seconds or so. Each bolt is
forked and jagged, flickers through two to four return strokes, lights
the clouds and the scene, and glows with bloom on high quality. Its
thunder (`sounds/Thunder.mp3`, or one of the two rolls in
`sounds/RainAndThunder.mp3`) follows it, later and softer the further off
it struck. The weather is only for show: it changes nothing in the game.

**A game ends** when a slab misses the tower entirely, when the water rises
over the top, when the game's time limit runs out, or when the player leaves
it.

**Modes and limits**, picked on the start panel:

| Mode | Slab speed | Perfect window | Water | Counts |
| --- | --- | --- | --- | --- |
| Easy | slowest | widest | slowest | 75% |
| Medium | | | | 100% |
| Hard | fastest | narrowest | fastest | 150% |

A slab limit of 10, 5 or 3 seconds drops each slab wherever it is once it has
swung that long, and counts 110%, 125% or 150% on every drop. A game length
of 5, 3 or 1 minute ends the game when it runs out, and counts 110%, 125% or
150% on the whole game.

**Scoring.** Each drop scores its layer's points, 10 plus the layer number,
so the score grows with the game. Then:

| | |
| --- | --- |
| A perfect | 200%, plus 10% for each perfect before it in a row, up to 300% |
| A cut | the share of the slab that stayed on, never under 25% |
| Dropped on the slab's first pass over the tower | 125% |
| On its second pass | 110% |
| The slab limit | as above, on every drop |

The game's total is then scaled by the mode, the game length, and the time
survived: 1% more for every 6 seconds, up to 50% at five minutes.

**The window.** The game always fills the window, with no header or footer.
Added to the home screen, it opens full screen.

**The Edge Tray**, top right, per `edge-tray-spec.md`: sound,
races, the leaderboard, settings, the theme, and the coffee link. Its tab
slides it off the edge, and the choice is remembered.

**Instant replay.** When a game ends the camera pulls back to show the whole
tower, then the game plays itself back (a setting turns this off), sounds
and all. Play and pause, a step back or forward one slab at a time, a
timeline, and 0.5x, 1x, 2x or 4x as in the word rain game, the speed picked
last remembered in this browser. Space, and the left and right arrows, work
too. The panel folds away to watch the replay with nothing in front of it.
While a replay shows, the camera is free: drag to turn round the tower and
look from higher or lower, pinch or scroll to zoom, drag with two fingers
(or the right mouse button, or Shift) to move up and down it, and
double-tap to put it back.

**Pictures.** The camera button on the replay bar, or P, saves a PNG of the
scene at that moment, from wherever the free camera is looking: only the
canvas, so none of the panels, score cards or buttons over it. It is drawn
again off screen at 4K, 3840 pixels along the longer side (3840 x 2160 on
a 16:9 screen), in the graphics quality picked in Settings, held to 4K
UHD's pixel count in all and to about 6 megapixels on a phone to spare GPU
memory. It holds everything the player could see (the screen, less the
panel along the bottom of a narrow screen), zoomed out just enough that
all of it fits above the caption band, with a little more of the scene
round it, so nothing has to be framed round the band. A frosted band along the bottom, in the game's font and the theme's
colours (`shot.js`), names the player if they have a name, then the final
score, height, mode, perfects and best run (and autoplay, if it played),
the seed and the day it was played ("3 Nov 2026"), with uwuStack and the
site's address in the corner. A game just played is dated when it started.
A long replay link carries the day as `&played=` (base 36 seconds, beside
the record's token so older builds ignore it); a short link's is kept by
the API, the server's own start time for a game it checked. An older short
link to an unchecked game shows the day the link was made, and a long link
from before `played=` shows no date.
It goes straight to the browser's downloads on every device.

**Liquid glass.** On High, the panels, buttons and score cards are drawn as
liquid by `liquid-glass.js`, to `docs/liquid-glass-spec.md`: they bend the
scene behind them, are lit from above, swell under a press, and melt together where they come
close, as the tray's buttons do when they pour back into its tab. Nothing
ripples. The text and controls on them are ordinary page elements and never
bend. Low, a browser without WebGL2, a reader who asks for less transparency
or forced colours, and a device that cannot keep up all get the plain frosted
glass. Reduced motion keeps the glass and stops the swelling. After changing
`js/liquid-glass.js` or `css/liquid-glass.css`, change the spec's copy too:
`scripts/check-liquid-glass.mjs` fails if they differ.

**Quality.** Settings has High and Low graphics. Low draws one pixel per
CSS pixel without antialiasing and gives the water a coarser mesh and no
fine ripples, for a smoother game on a slower device. High also gives the
sun soft shadows, cast by the tower, the pieces, the island and its plants
onto each other and onto the water, and finishes every frame with
post-processing (`post.js`): the scene is drawn into a multisampled,
half-float picture with its depth, then ambient occlusion where surfaces
meet, strong god rays fanning out round the tower from the sun, a lens
flare (glare, starburst, a streak, a halo ring and ghosts) whenever the sun
is in view and not hidden behind the tower, a soft
bloom on whatever is brighter than white, a gentle colour grade, a vignette
and a speck of dither go on it on the way to the screen. Low skips all of
it and frees its memory.

**The sun.** Each game puts the sun somewhere a little different, turned
round and raised or lowered by the game's seed, and it wanders slowly as
the game goes on, by the game's own clock, so a replay sees the same sky.
The water's glint, the key light and its shadows follow it.

**Sharing a replay.** Share replay makes a link, through the device's share
sheet where it has one and the clipboard otherwise. Online, it is a short
link such as `/r/Xk3m9QaB`, stored by the API; one for a game the API
started is copied from the server's own record and marked checked. Offline,
or if the API is unavailable, the link carries the whole game instead,
`/?watch=1.BCDFGHJK.m.0.0.6y0.zAjSBu4F...`, and opens offline once the site
has been visited. A shared replay's score is worked out from its taps, and
says whether the leaderboard checked it.

**Seeds.** Every game has one, such as `BXK4-M9TR`. It decides which way
growing slabs grow and the colours of the tower and sky. The same seed and
the same taps are always the same game.

## Races

Per `STUN-p2p-spec.md`, with the relay fallback from `CFTURN-p2p-spec.md`.
A guest first tries the direct path over STUN, which works on the same wifi
or a hotspot. If that cannot open within 15 seconds, the guest asks
`/api/turn` for short-lived Cloudflare TURN credentials and tries once more
through the relay (20 seconds), showing "Trying another route..." meanwhile.
A code that needed the relay is remembered for the tab, so a reconnect goes
straight to it. If the credentials cannot be had (endpoint off, rate limited,
Cloudflare down), the guest sees the usual "Could not reach" message, as
before. The host never uses the relay itself. PeerJS loads from cdnjs only
when somebody hosts or joins, and is never cached; `/api/turn` is never
cached either.

**The relay.** `api/turn.js` answers only pages on this same site (plus any
listed in `TURN_ALLOWED_ORIGINS`) and needs `CF_TURN_KEY_ID` and
`CF_TURN_API_TOKEN`; without them it answers 503 and races stay STUN-only.
Credentials last four hours. The per-IP limit is a Vercel Firewall rule (see
the root README), not code. Cloudflare bills data it sends to clients past
1,000 GB a month free; only sessions whose direct path failed use it, at
roughly 80 MB per relayed guest-hour. Watch usage under Realtime in the
Cloudflare dashboard. **Emergency stop**, fastest first: delete or regenerate
the TURN key in Cloudflare (immediate), or set `TURN_DISABLED` in Vercel and
redeploy. When relayed, Cloudflare carries the encrypted traffic and sees
both devices' IP addresses, never the content.

**Testing the relay.** Open `/join?id=CODE&relay=1` to skip the direct
attempt, then check `chrome://webrtc-internals` or `about:webrtc`: the
selected pair has a `relay` candidate.

One device hosts with a six character code, a link (`/join?id=CODE`) or a
QR code; up to seven others join. The host starts a race with the settings
on its start panel. After a three second count, every device builds its own
tower from the same seed, so nobody's taps wait on the wifi. Each device
reports its height and score; the host sends the whole table to every guest
20 times a second, which is also the heartbeat. The table shows top left
during the race and in the result panel after it. The highest score when the
last tower falls wins, and the host can start the next race straight away. A
guest that reloads or drops rejoins with the same code.

Each player's tower is an ordinary game: started online, it gets its own
start ticket with the race's seed and can go on the leaderboard.

## Online matches

"Find a match" in the race panel pairs a player with strangers. They pick a
size, 2 to 8 players (a host and up to seven guests, as for a race), and
`js/matchmaking.js` polls `POST /api/match` about every two seconds. The
queue is one table shared by every uwugames app (`uwugames_matchmaking`);
only players who chose the same size are matched, by skill first. **Skill**
is the browser's percentile (0 to 1, 1 best) of its best leaderboard score
among every name's best, worked out on the server from the games that
`client_key` started (`uwustack_match_skill`, called by `api/_lib/skill.js`;
the browser never sends it). No game on the board means unrated, counted as
0.5, and so does the function not being applied yet. The window starts at
plus or minus 0.1 and widens until, after **30 seconds**, anyone matches.
The longest waiting player hosts, with a fresh code and their own race
options, which the others see on "Match found". The host starts the race
once everyone is in, or after 30 seconds with at least one guest; nobody
joining stops the match with "Search again". A guest retries
`peer-unavailable` every 2 seconds for 20 seconds while the host registers.
After that it is an ordinary race, ranked the same way as any other.

**Reload.** A match is remembered per tab (`sessionStorage`
`uwustack.onlineMatch`, forgotten after 15 minutes, on leaving, or when the
match cannot be rejoined). After a reload the host hosts the same code again
as an ordinary party and starts by hand, and a guest rejoins that code, trying
every 2 seconds for up to 20 seconds. A reload never starts a new search. A
race in progress is not restored: the tab lands in the lobby.

## The leaderboard and anti-cheat

A game counts only if it started while online: starting asks
`/api/game/start` for a ticket, whose time comes from the server. A game
started offline plays the same and says it is not scored.

The page sends the end of every game to `/api/game/finish` the moment it
ends, so the server's clock stops then. On submit the API trusts nothing but
the name. It plays the game again from its seed and taps with the same
modules, works the score out itself, and refuses a game that:

| Code | When |
| --- | --- |
| `autoplay` | autoplay played any of it |
| `not_this_game` | is on a different seed or settings from its ticket |
| `bad_record` | has taps that do not make a game, such as taps after it ended |
| `too_fast` | ran faster than the server's clock: game time only moves while the game is on screen, so it can fall behind but never get ahead |
| `inhuman` | has taps closer together than a hand can tap, more than now and then, or perfect drops that sit dead centre over and over, which a script's do and a person's never do |

The database then refuses one that:

| Code | When |
| --- | --- |
| `not_yours` | comes from a browser other than the one that started it |
| `already_submitted` | is already on the board |
| `mismatch` | ended with other taps than the ones first reported |
| `overlap` | was played at the same time as another game under the same name |

Autoplay belongs to a game, not to the page: a game it touched stays off the
leaderboard, and the next game starts clean. None of this proves who tapped.
It stops scripted, doctored and autoplayed games.

Two boards, after MRT Station Guesser's: each name's best game, and every
game under a name added up.

## Offline and updates

Everything the page loads is precached, three.js and the Jua font included,
so the site opens and plays with no connection, replays and long replay
links too. Only the leaderboard, short replay links and races need the
network. Nothing under `/api/` is ever cached.

A new service worker installs and waits. The update bar offers Reload or Not
now, and nothing reloads until the player asks. Bump `VERSION` in `sw.js` on
every change to anything in this directory.

## API

| Endpoint | Body | Returns |
| --- | --- | --- |
| `POST /api/game/start` | `client_key, mode, seed, difficulty, turn, game` | `game_id, seed, created_at` |
| `POST /api/game/finish` | `game_id, client_key, record` | `elapsed_ms` |
| `POST /api/game/submit` | `game_id, client_key, name, record` | `name, score, layers, elapsed_ms, rank, best_score, total, games, total_rank` |
| `POST /api/leaderboard/name` | `name` | `name`, cleaned, or a `400` saying why not |
| `GET /api/leaderboard` | `?board=best`, `?board=tallest` or `?board=total` | `board, entries`, cached 30 s |
| `POST /api/replay/create` | `game_id, client_key, name?`, or `record, name?, played_at?` | `id`, for `/r/<id>` |
| `GET /api/replay` | `?id=` | `record, name, verified, created_at, played_at`, cached a day |

`mode` is `solo` or `party`. `record` is `js/record.js`'s shape. Errors are
`{ error, message? }` with a matching status. Start and finish are limited to
120 an address per 10 minutes, submit and replay create to 60.

## Environment variables (Vercel)

Documented in `.env.example`. `.vercelignore` keeps every env file out of
deployments, since anything in this directory would otherwise be served.

| Variable | Used for |
| --- | --- |
| `SUPABASE_URL` | The shared uwuapps project. |
| `SUPABASE_SERVICE_KEY` | Service role key. Server side only, never sent to a browser. |
