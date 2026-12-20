# Muse-ing design

The landing page at `/` is a scroll-driven 3D film. A cyber-veteran monkey in a black suit, sunglasses and a smoking cigarette plays a slung guitar in a red studio. As you scroll, the camera moves through five shots. Copy, the list of upcoming gigs and a booking form appear over the scene. A normal page footer follows the film.

This guide starts from the landing page, because every other screen borrows from it: the login and sign-up cards, the artist, venue and admin portals (section 9) all use its type, its cream-on-ink colour and its buttons.

The art direction follows a fashion-runway landing reference: low worm's-eye angles, a saturated red studio, and heavy extra-wide uppercase titles that decode in. Everything in the scene is Muse-ing's own: the character, the guitar, the smoke and the copy.

---

## 1. Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router, webpack dev). Read `node_modules/next/dist/docs/` before using Next APIs |
| 3D | React Three Fiber, three 0.170, drei (`MeshReflectorMaterial`), `@react-three/postprocessing` (Bloom) |
| Styling | Tailwind CSS v4 plus the landing classes in `app/globals.css` |
| Display font | Archivo with the `wdth` axis, via `next/font/google` (`--font-display`) |
| Icons | `lucide-react` |

The page does not use Framer Motion. All motion comes from one damped scroll value, read every frame.

---

## 2. Page structure

```
<Experience>                         components/monkey/experience.tsx
  <div runway  height: 560vh>        scroll length of the film
    <div sticky h-screen>
      <Stage/>                       WebGL canvas (client only, ssr: false)
      <Overlay/>                     DOM copy, gigs, form and header
      <MuseLoadingScreen/>           the site loader, held until the canvas is ready
  <Footer/>                          normal document flow after the film
```

- **Scroll mapping:** `t = scrollY / (runway height − viewport height)`, clamped to 0..1. `t` is measured over the runway only, so scrolling into the footer doesn't move the film.
- **Damping:** `scroll.target` holds the raw value. `scroll.value` follows it with `damp(…, 4.5)` and is what everything reads.
- **Windows:** `win(t, a, b, c, d)` fades a block in over a→b, holds it, and fades it out over c→d. `smooth(a, b, t)` is a smoothstep.
- **One scene per gesture:** `components/monkey/snap.ts` pages the film. A wheel flick, a swipe or an arrow key glides to the next scene's stop (`STOPS` in `store.ts`, plus the far end of the gig row), the camera bobs gently as it lands, and further scrolling is held off for 320 ms so a hard flick can't fly past a scene. A scroll left resting between scenes (the scrollbar, Home/End) glides on to the next stop in the direction it was going. Lists and form cards that can scroll themselves scroll first. Past the runway (the footer) nothing snaps.
- **Jumps:** the menu and footer links call `jump(p)`, which glides to film position `p` with the same motion. For example, `jump(1)` goes to the booking form.
- **Without WebGL:** the canvas isn't mounted and the overlay still works.

---

## 3. The five scenes

| # | Scene label | Scroll `t` | Camera | On screen |
| --- | --- | --- | --- | --- |
| 1 | The grin | 0 – 0.10 | Worm's-eye close-up from under the chin, orbiting slowly | The giant **MUSE-ING** title with **LIVE MUSIC** under it, a hairline and two fine columns |
| 2 | The exhale | 0.13 – 0.29 | Orbits round to a clean side profile while he exhales smoke | "A live music experience" and what Muse-ing does for the crowd, artists and venues |
| 3 | The strut | 0.37 – 0.56 | Shin-high camera looking up as he walks toward you, pushing in to knees-up | "Your night, your call" with the setlist and table copy |
| 4 | The gigs | 0.60 – 0.79 | Drops to floor level; he walks up out of frame | "Upcoming gigs": a row of cards that slides sideways as you scroll |
| 5 | The smash | 0.80 – 1.0 | Swings round to the front | He lifts the guitar by the neck and smashes it into the "glass", which cracks; a white flash; the booking form |

The camera keyframes are `CAMERA_KEYS` in `components/monkey/store.ts`, calibrated for a 28° vertical FOV. Between keys the camera eases with a smoothstep.

**Framing offsets:** these slide the frame sideways using the camera's view offset, without changing perspective.
- On landscape screens, scene 3 frames him right of centre (`walkFraming`), leaving the left side for copy.
- On portrait screens, the scene 2 profile is pulled in from the right edge (`PROFILE_SHIFT = 0.3`).

**Smash timing:** `SMASH` in `store.ts` holds the moments `grab`, `windUp`, `strike`, `crack` and `form`. The monkey, the glass and the overlay all share them.

### Scene 1: the title fold

- **Placement:** **MUSE-ING** and **LIVE MUSIC** are page text (`components/monkey/hero-title.tsx`) in the same `.title-x` type as every section title, so they stay sharp whatever resolution the 3D scene renders at. The title may take 96% of the frame width, capped at 95% of its height, and starts 9% from the top (3% on wide screens), which keeps it clear of his head.
- **Colour:** cream (`#f4efe6`) with the soft shadow of `.title-x`.
- **Fold:** as you scroll (`t` 0.005–0.05), "ING" slides into the dash, then the M slides over "USE" up to the dash, leaving **M-** centred.
- **LIVE MUSIC:** cream, no pill, small and widely tracked so it doesn't compete with the word. It fades as the title folds.
- **Exit:** **M-** flies to the top left (`LOGO_FLY`) and becomes the header's logo.

### Next-section button

Every section but the last has a glass pill at the bottom centre (`components/monkey/next-scene.tsx`): "Scroll down · " and the next section's name. It glides there on click, and comes and goes with the section's copy. On the gigs it skips the rest of the row and goes straight to the form.

### Scene 4: gigs

- **Data:** up to 24 events from `/api/public/events/search?when=upcoming`, falling back to `when=all` if there are none.
- **Cards:** about 6 visible per row on desktop and about 2.5 (40vw each) on phones, at a 4:5 aspect ratio. Each card shows the date, an index (`01`, `02` …), the title, the artist, the venue and the price ("Free" when 0).
- **Sliding:** while the scene holds, scrolling maps to the row's `scrollLeft`, so every gig passes by. You can still swipe or scroll the row by hand.

### Scene 5: form

- **Inquiry types:** three tabs: Reserve, Host and Join as artist. Submissions POST to `/api/public/events` with `inquiryType`.
- **Reserve extras:** Reserve adds an event picker and a "Direct ticket checkout" link to `/book/[id]`.
- **Card style:** the form sits in a `card-noir` panel over a dark scrim. It appears through a white flash after the glass cracks.

---

## 4. The character

The monkey is built entirely in code in `components/monkey/monkey.tsx`. There are no model files.

His head is worked out once and baked: `scripts/bake-head.mjs` (`npm run bake:head`) writes the mesh distances and painted skin maps to `public/muse/head/`, and the landing downloads them (`head-client.ts`) instead of spending seconds of CPU on every visit. If the baked files can't be loaded, the browser computes them in workers. After editing `head.ts`, bake again; the build checks that the bake is current.

| Part | Design |
| --- | --- |
| Proportions | Lanky runway build: `BODY = { head 0.86, torso 1.4, legs 1.7, arms 1.2, width 0.88, hips 1.16 }` relative to the original sculpt. Hands, shoes and the guitar keep their sculpted shape |
| Head | A distance-field sculpt with painted skin: pores, creases and a warm muzzle. Fur shell layers, red-lit visor sunglasses |
| Mouth | A sharp, matte, dark lip slit that the upper lip rolls over. The lips part around the cigarette in the right corner (`CIG_X = 0.3`) |
| Cigarette | Black filter with a red band, paper and a glowing ember. Smoke drifts from the ember, and the exhale comes from the mouth in scene 2 |
| Outfit | A single black suit: coat with a skirt, waistcoat, shirt, red tie and belt. There is no outfit switcher |
| Right arm | A worn veteran cyber arm: graphite armour plates over bare-metal chips, a dark synthetic-muscle core, fibre bundles and visible spinning brass gears |
| Shoes | Polished black calf Oxfords: a tall toe box, toe cap and heel counter seams, a laced throat, a slim welted leather sole and a stacked heel |
| Guitar | Slung in front on a cognac leather strap. The right hand strums by the bridge on the beat; the chrome left hand frets under the neck and changes chord every two strides |

### Motion

- **Walk:** procedural, after the reference.
  - The weight shifts clearly onto each nearly straight standing leg, and the free foot kicks back with the knee bent about 70°.
  - One gait cycle (two steps) takes 1.9 s.
  - It plays over `t` 0.29–0.82 (`walkWeight`).
- **Feet:** each step runs heel strike → flat foot → heel rise → push-off from the ball, then the toes point down through the kick-back and up again to reach for the next step.
- **Floor contact (root motion):** he walks on the spot. The world moves with whichever contact point is on the floor: the heel as he lands, the ball as he pushes off. The floor texture, light bars and dust read `travel.z`, so the planted foot stays fixed and he never glides.
- **Arms:** two-bone IK keeps the elbows on human bend planes while the hands follow the guitar.
- **Playing:** a "groove" at twice the step rate drives the strum and a downstroke accent. The accent dips his shoulder, gives his chest a little and nods his head.
- **Idle:** breath, a slow look-around, and the 9-second smoking cycle (drag, hold, exhale) while he isn't walking.

---

## 5. The studio

`components/monkey/studio.tsx` and `stage.tsx`

| Element | Design |
| --- | --- |
| Backdrop | A camera-following sphere with a screen-space radial gradient that is the loading screen's, stop for stop: `radial-gradient(85% 70% at 50% 42%, #9e0a14 0%, #6b0510 38%, #170306 78%, #070709 100%)`, mixed in sRGB and converted to linear so the composer's output pass lands on the same hex. No film grain, only a still sub-visible dither so the falloff doesn't band |
| Floor | A glossy red reflective floor: `MeshReflectorMaterial`, colour `#7a0a12`, mirror 0.6, mix strength 3.2, with a worn tile texture and an edge fade |
| Light bars | 16 floating white capsules (HDR, not tone-mapped, so they bloom). They wrap along z as he walks |
| Dust | 500 pale pink points drifting with the walk |
| Glass | An invisible plane in front of him that shows a radial crack texture at the strike |
| Bloom | Intensity 0.85, luminance threshold 0.95, mip-mapped |

### Lighting (do not change)

The lighting on the monkey is fixed. Restyle the studio with the backdrop, floor and bars, never with the lights.

| Light | Values |
| --- | --- |
| Hemisphere | `0x2a2a30` / `0x050505`, 0.45 |
| Key (shadows) | Directional `[-9.8, 12.6, 8.4]`, white, 2.2, shadow map 2048 |
| Fills | Directional `[3, 0.2, 3]` `0xc9d2ff` 0.32; `[-3.2, 1.2, -3]` white 1.3; `[3.4, 2, -2.8]` white 1.6 |
| Rim | Point `[-4, 2, -3]` `0xb04aff`, 18 ± 2 (slow pulse), distance 16 |
| Warm fill | Point `[3, 1, 4]` `0xffa040`, 8 |
| Lamp warmth | Point `[7, FLOOR+5.6, -4]` and `[-8, FLOOR+5.6, -7]`, `0xffa23a`, 45, distance 16, decay 1.7 |

---

## 6. Typography

Two families do all the work. **Archivo** (variable width, `--font-display`) is the voice: titles, labels and, in the portals, buttons, always in capitals. **Figtree** is the body: sentences, names, numbers in running text.

| Class | Use | Spec |
| --- | --- | --- |
| `.title-x` | Section titles, menu items, the footer wordmark | Archivo 800, `wdth` 125, uppercase, line height 0.92, tracking −0.015em, cream, soft dark shadow |
| `.micro` | Labels, pills, card metadata | Archivo 700, `wdth` 112, 9.5px, tracking 0.14em, uppercase |
| `.fine` | Body copy | Figtree, 11.5px, line height 1.55, cream at 62%, soft dark shadow |
| Buttons | Every button on the site (see Buttons in section 7) | Archivo 800, `wdth` 112, 13px, tracking 0.06em, uppercase, 48px tall |

These are the landing's sizes, set for a few words floating over a film. Screens people work in use the same classes at the reading scale in section 9.

**Title sizes:**
- Scenes 3 and 4: 30px on phones, 38px on desktop.
- Scene 2 runs larger:
  - title: 38 / 58px
  - opening line: 15 / 18px
  - list text: 14 / 16px
  - list labels: 11 / 13px
- Form: 32 / 44px.

**Decode titles:** every section title "decodes" in. When its section passes 35% visible, characters flicker as block glyphs at 40% opacity and resolve left to right into solid type. They reset once the section has gone, so the effect plays again on the way back.

**Section openers:** a row of three small cream dots (`.dots`) sits above every title.

---

## 7. Colour

| Token | Value | Use |
| --- | --- | --- |
| Cream | `#F4EFE6` | All type, the dots, the menu lines, the progress bar, the primary button |
| White | `#FFFFFF` | Hover states, the smash flash |
| Ink | `#0b0a0e` / `#070709` | Card and menu panels, page background behind the canvas |
| Studio red | See the backdrop and floor in section 5 | The scene itself |
| Footer red | Radial `#5a0910` → `#1a0507` → `#070709` | Footer background, continuing the studio |

There is no amber or yellow on the landing. Accents and hovers are cream or white so they hold contrast against the red. Muted text uses cream at reduced opacity (45–70%) rather than a second hue. In the artist portal the floor is 70% (section 9).

### Buttons

There is one button, used on every page: the landing, login and sign-up, and the artist, venue and admin portals. Use the component, never the classes directly.

```tsx
import { Button, buttonClass } from "@/components/button"

<Button>Create playlist</Button>                           // primary
<Button variant="secondary" size="sm">Rename</Button>
<Button variant="danger">Reject refund</Button>
<Button block type="submit">Sign in</Button>               // full width
<Link href="/login" className={buttonClass({ variant: "secondary" })}>Sign in</Link>   // a link that looks like a button
```

| Variant | Look | Use |
| --- | --- | --- |
| `primary` | Flat cream `#F4EFE6`, ink `#0b0a0e` type, white on hover | The next thing to do. One per group |
| `secondary` | Dark tinted (`rgba(16,14,20,0.72)`), a 1.5px cream outline at 55% that goes solid on hover, cream type | Everything beside the primary |
| `danger` | Studio red `#D92323`, white type | Live, clash and destructive actions only |

| Size | Spec |
| --- | --- |
| `md` (default) | 48px tall, 13px type |
| `sm` | 40px tall, 12px type: rows, toolbars, dialogs |

- **Type:** the title's voice, so buttons are as clear as the titles: Archivo 800, `wdth` 112, uppercase, tracking 0.06em. Never mixed-case Figtree; it goes thin on cream.
- **Wording:** a verb and its object ("Add song", "Load songs"). An icon alone needs an `aria-label` and a title. Icons inside are 16px at stroke 2.6.
- **States:** 2px cream focus ring, pressed scales to 0.97, disabled drops to 55% opacity.
- **Where the look lives:** `app/globals.css` under "Buttons", in the components layer so a utility on a button (`px-10`, `gap-3`) still wins.

Other controls that are not buttons: nav and tag pills (`.pill-dark`, Liquid Glass, section 8), the site menu button (`.glass-button`), and round icon buttons in list rows. The promoter portal still uses its older `components/ui/button.tsx`.

---

## 8. Liquid Glass

Muse-ing's controls follow Apple's Liquid Glass: a clear material that floats over the content, lets the colour behind it through, and catches light on its edges. The styles live in `app/globals.css` under `@layer components`, so Tailwind utilities still override position, size and colour.

### Where it goes

Glass is for the **controls and navigation layer** that floats over content. Never put content itself in glass.

| Use glass | Keep solid |
| --- | --- |
| The menu button and panel | Content panels (`.card-noir`), gig cards, tables, lists |
| Header and nav pills (`.pill-dark`) | Buttons (section 7): the cream primary and the outlined secondary are solid, so their type always reads |
| | Page backgrounds, the studio, the footer |
| Sticky top bars and side rails | Form fields (they stay underline fields) |
| Sheets and dialogs, mobile drawers, toasts | Long-form text |

### The three strengths

| Class | Look | Use |
| --- | --- | --- |
| `.glass` | Clear: a white sheen from 20% to 6% over the blurred backdrop | Small controls over imagery or the studio red: the menu, `.pill-dark` |
| `.glass-thick` | Tinted dark (`rgba(16,14,20,0.62)`), blur 30px, saturate 170%, softer highlight | Surfaces that hold text or forms: drawers, notices; admin dialogs use the same recipe |
| `.glass-bar` | Tinted dark (`rgba(11,10,14,0.6)`), square, a hairline light rim | Sticky top bars and side rails (admin, artist dashboard, venue page) |

### The recipe

Every glass surface has five layers:

1. **Backdrop:** `backdrop-filter: blur(22px) saturate(185%) brightness(1.06)`, so the colour behind (usually the studio red) shows through richer, not greyer.
2. **Sheen:** a diagonal white gradient over it.
3. **Specular highlight** (`::before`): a radial white glow on the top-left, where light catches the curve, and a faint one bottom-right.
4. **Rim** (`::after`): a 1px border masked to the edge, brightest top-left (70%) and bottom-right (38%), nearly clear between.
5. **Depth:** an inset top highlight, an inner glow, and a long soft drop shadow (`0 24px 60px -18px rgba(0,0,0,0.6)`).

### Motion

- **Spring:** glass moves on `cubic-bezier(0.32, 0.72, 0, 1)`.
- **Press:** controls grow to 1.04 on hover, with a brighter sheen, and squash to 0.95 on press.
- **Appearing:** panels grow out of the control that opened them (scale 0.6 → 1, blur 6px → 0, from the button's corner) and shrink back into it.
- **Menu icon:** the menu's three lines morph into an X.

### Accessibility

- **Contrast:** text on glass is cream at 90% or more. Over busy imagery, use `.glass-thick`.
- **Focus:** every glass control shows a 2px cream focus ring.
- **Reduced transparency:** glass becomes a solid dark surface (`rgba(20,18,24,0.96)`) with no blur.
- **Reduced motion:** springs and scaling turn off and only fades remain.

## 9. Portals, login and sign-up

The screens people work in are the landing turned down: the same cream on ink, the same three dots over a title, the same card and buttons, with no film behind them.

| Screen | Shell |
| --- | --- |
| Login, sign-up, an artist's first steps (payout, verification) | `components/noir-card-page.tsx`: the footer-red gradient, a faint giant **M-** behind one `.card-noir` |
| Artist portal (`/artist`) | `.admin-noir` page, `.glass-bar` side rail (a top bar and drawer on phones), `.admin-panel` content panels |
| Admin and venue portals | `components/portal-shell.tsx` with the same rail and panels (`app/admin/admin-noir.css`) |

### The reading scale (`.artist-clear`)

Artists use their portal mid-show, on a dim stage, at arm's length. The landing's 9.5px labels and 11px spaced buttons don't survive that, so anything inside `.artist-clear` (the artist portal, login, sign-up and their dialogs) keeps the landing's voice at a size that reads. The rules are at the end of `app/globals.css`.

| Element | Landing | Reading scale |
| --- | --- | --- |
| `.micro` labels | Archivo 700, 9.5px, tracking 0.14em | Archivo 800, 12.5px, tracking 0.08em |
| `.fine` body | 11.5px, cream 62% | 15px, cream 86%, no shadow |
| Fields | 14px, underline at 20% | 16px, underline at 40% |
| Running text and list rows | — | 15–16px for names and song titles, 13.5px or more for the line under them |
| Muted text | cream 45–70% | cream 70% or more |

Buttons are the same here as everywhere else (section 7).

### The practice tour

A first-time artist is offered a practice run of the portal (`app/artist/tour.tsx`), and can start it again from the menu. It lights up one element at a time, found by its `data-tour` name, and waits for the artist to do the step. While it runs, the portal reads and writes `app/artist/practice.ts` instead of the server, so nothing is saved or public. When you move or rename something the tour points at, keep its `data-tour` name; a new write the tour reaches needs a case in `practice.ts`.

The venue portal has its own practice night (`app/venue/tour.tsx`, `app/venue/practice.ts`): a gig tonight with guests to tick in at the door, the artist's songs and two artist invoices to pay. Its pages fetch through `venueFetch`, which the practice answers while it runs, and the guide itself is shared (`components/tour-guide.tsx`). Like the real portal, the practice never shows a venue any tips.

## 10. Interface around the film

- **Header:**
  - One menu button at the top right, 28px from the edges on phones and 48px / 40px on desktop. It's the shared `components/site-menu.tsx`, also on the loading screen.
  - A quiet "Live music · Real-time setlists" tag in the centre on desktop.
- **Menu:** `components/site-menu.tsx`, a Liquid Glass button and panel (section 8).
  - Items: Upcoming gigs, Book or host, Join as artist (with a one-line hint on wider screens), a hairline, then All events and Artist login.
  - On the landing the first three glide the film (`onPick`). Elsewhere they link to `/#gigs`, `/#book` and `/#join`, which the landing glides to on arrival.
  - It closes on Escape, a click outside, or picking an item.
- **Bottom bar:**
  - The scene label ("03 / 05 · The strut") and a thin progress bar on the left.
  - "Gig index" on the right.
  - The bar fades out for the smash.
- **Entrances:**
  - `.rise` slides a block up 28px out of a 7px blur as its window opens.
  - `.rise-late` follows a beat later, so body copy arrives after its title.
  - All of these read `--p`, the section's visibility, which the scroll loop sets.
- **Footer** (`components/monkey/footer.tsx`):
  - "Live music, shaped by the room" with a mail pill for hello@museing.live.
  - Explore, Artists and Venues link columns.
  - A full-width **MUSE-ING** wordmark at 14.5vw on one line.
  - The copyright line and "Back to top".

---

## 11. Loading screen

`components/muse-loading-screen.tsx` is the one loading screen for the whole site: `app/loading.tsx` while a route loads, the live portal's intro, and the landing while the studio is built (`isLoading={!ready}`, label "Sculpting the studio").

- **Scene:** a cut of scene 1. The studio-red backdrop gradient with a floor glow. No film grain, to match the rest of the site.
- **Title:** **MUSE-ING** decodes in left to right. Unresolved letters are cream blocks the size of their letter, flickering through the landing's █▓▒░ opacities, so nothing reflows. It then folds to **M-** (USE and ING fade, then close up), with **LIVE MUSIC** under it. The word is sized `clamp(40px, 14vw, 220px)` so it fits in one line at any width.
- **Progress:** a thin cream ring around **M-** (a faint full circle with a brighter arc that fills clockwise from the top), fading in once the title has folded. Under LIVE MUSIC, the label and the percentage ("Tuning the room 64%").
- **Chrome:** the three dots, the centre tag and the site menu along the top. Muse-ing's features cycle along the bottom, one a second.
- **Timing:** decode 0.9 s, fold at 1.35 s, a minimum time on screen (2.2–2.6 s), then a 0.45 s fade. The ring fills to 90% and completes when loading ends. If one loader replaces another within 0.4 s, the new one carries on from the old one's time instead of restarting.
- Reduced motion shows **M-** straight away.

## 12. Responsive rules

- **Gutters:** 20px on phones (`px-5`), 32px from `sm` (`px-8`).
- **Overflow:** no horizontal page scroll at any width. The footer wordmark uses `whitespace-nowrap` and is sized to fit.
- **Scene 2 copy:** bottom-anchored on phones, centred left at 7vw on desktop.
- **Scene 3 copy:** sits above the bottom bar on phones.
- **Camera framing:** adjusts for portrait and landscape (section 3).

---

## 13. Files

| File | Role |
| --- | --- |
| `app/page.tsx` | Renders `<Experience/>` |
| `components/monkey/experience.tsx` | Runway height, scroll → `t`, jump, footer placement |
| `components/monkey/store.ts` | Scroll state, `win` / `smooth`, camera keys, framing, `BODY`, `SMASH`, `walkWeight`, `travel` |
| `components/monkey/stage.tsx` | Canvas, camera rig, lights, glass, bloom |
| `components/monkey/studio.tsx` | Backdrop, floor, light bars, dust |
| `components/monkey/monkey.tsx` | The character: sculpt, materials, rig, walk, guitar play, smash |
| `components/monkey/head.ts`, `head-client.ts`, `head.worker.ts`, `scripts/bake-head.mjs` | His head: the sculpt and skin, loading the baked files, and baking them |
| `components/monkey/snap.ts` | One scene per scroll gesture |
| `components/monkey/smoke.tsx` | Cigarette smoke and the exhale |
| `components/monkey/overlay.tsx` | Header, menu, scene copy, decode titles, gigs, form, bottom bar |
| `components/monkey/footer.tsx` | Page footer |
| `components/muse-loading-screen.tsx` | The site loading screen (section 11) |
| `components/site-menu.tsx` | The Liquid Glass menu (sections 8 and 10) |
| `components/noir-card-page.tsx` | The card page for login, sign-up and first steps (section 9) |
| `app/globals.css` | `.title-x`, `.micro`, `.fine`, `.dots`, `.rise*`, `.pill-dark`, `.card-noir`, `.field-noir`, `.glass*`, the button styles, and the `.artist-clear` reading scale |
| `components/button.tsx` | The one `Button` component and `buttonClass()` for links (section 7) |
| `app/admin/admin-noir.css` | The portals' dark page, panels and fields |

---

## 14. Guardrails

- Don't change the lights on the monkey.
- Keep the single black suit; there's no outfit switcher.
- No amber or yellow on the landing; accents stay cream or white.
- Liquid Glass is for controls and navigation only, never content. Use the shared classes (section 8) rather than one-off blur styles.
- The walk must never glide. Anything that moves with the world reads `travel.z`.
- Artist-facing screens sit inside `.artist-clear` and follow the reading scale (section 9): no text under 12.5px, muted text at 70% or more.
- Buttons come from `components/button.tsx`. Don't write `btn-*` classes or one-off button styles in a page.
- Keep scenes few and well placed. Add copy inside an existing scene before adding a scroll section.
- Check every change on phone and desktop widths with no console errors. The page takes 30–50 s to load in the in-app browser.
