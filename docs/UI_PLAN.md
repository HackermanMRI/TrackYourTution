# TrackYourTution: UI Plan

Status: **Approved** (2026-12-21) · revised after the UI review (2026-12-21): glass limited to controls, faked frost on cards, safer Paid flow, partial/waived states, contrast fixes
Priorities, in your order: **1. Animation**, **2. Interface showcase**, then everything else.
Target: phones first (360–430 px wide). Desktop gets the same layout, centred, max 480 px.

---

## 1. Design direction: "Aurora Glass"

A dark, deep-space background with slow-moving aurora light. Floating **liquid-glass** controls sit on top and bend that light. Content cards are calmer, frosted panels. Money numbers are large and alive: they count up, spring and glow.

Since each screen holds little, every screen has **one hero element** (a big total or ring), with everything else arranged around it. Empty space is used on purpose.

### Liquid Glass rules (borrowed from Apple's system, adapted for the web)
- **Real glass is only for the control layer**: tab bar, top bar, bottom sheets, dialogs, month picker, and the compact income pill. Content (cards, list rows, the buttons inside rows) never uses real glass.
- **At most 3 real-glass (`backdrop-filter`) surfaces on screen at once.** Every `backdrop-filter` surface is re-blurred on every frame the aurora moves, which is the main cause of dropped frames on mid-range Android.
- **Cards use faked frost, not `backdrop-filter`.** The backdrop is our own aurora, so a card can look frosted without sampling it: fill `rgba(7,6,26,0.60)` plus a 6% white overlay, a soft static top gradient and the 1 px highlight border. It looks the same as blurred glass over a soft aurora and costs nothing per frame. It also darkens the aurora under text, which is what makes the contrast numbers in §2 pass.
- **Never glass on glass.** Nothing with `backdrop-filter` sits inside another `backdrop-filter` element (the parent becomes a "backdrop root", so the inner one would blur only the parent and look flat). Controls on a sheet or dialog use fills and highlights.
- Glass recipe: `backdrop-filter: blur(12px) saturate(160%)` (lighter blur keeps the aurora's shapes visible, which reads as glass rather than fog), a 1 px inner highlight border (white at 18%), a soft top specular gradient. The SVG `feDisplacementMap` edge refraction on the tab bar works only in Chromium (Android Chrome). Safari (iPhone) shows the plain blur, and the design must look finished in that baseline.
- **Faked glass shine** (for row buttons and chips that must look glassy but sit in content): a gradient fill, a 1 px top highlight, a static specular streak and the moving light sweep, with no `backdrop-filter`.
- Corners are concentric: outer radius = inner radius + padding (sheet 28 px → card 20 px → chip 12 px). Pills are full capsules.
- Fallbacks: if `backdrop-filter` is unsupported, or **Reduce transparency** is on, glass becomes a solid `#1A1833` at 92% opacity. Safari doesn't tell web pages about the OS Reduce Transparency setting, so Settings has its own **Reduce transparency** switch (default: follow the OS where the browser exposes it). With `prefers-contrast: more`, surfaces turn solid with a 1 px white border at 40% and secondary text becomes `text-hi`.

---

## 2. Colour palette

| Token | Hex | Use |
|-------|-----|-----|
| `bg-void` | `#07061A` | Page background base |
| `aurora-violet` | `#7C5CFF` | Aurora blob 1, primary accent |
| `aurora-cyan` | `#22D3EE` | Aurora blob 2, links, focus ring |
| `aurora-magenta` | `#F472B6` | Aurora blob 3, highlights |
| `glass-fill` | `rgba(255,255,255,0.08)` | Glass surfaces |
| `glass-stroke` | `rgba(255,255,255,0.18)` | Glass edge highlight |
| `text-hi` | `#F5F3FF` | Primary text (18:1 on bg, ≥ 10.7:1 on a frost card) |
| `text-lo` | `#BDBBD8` | Secondary text (≥ 6.3:1 on a frost card over the brightest aurora) |
| `on-accent` | `#07061A` | Text and icons on the gradient, mint and amber buttons (≥ 4.6:1). White text is not used on these: it measures 1.8:1 on cyan |
| `paid` | `#34D399` | Paid (mint glow) |
| `due` | `#FBBF24` | Due, inside the grace window (amber) |
| `overdue` | `#FF7A8A` | Overdue (coral red; ≥ 4.7:1 as text on a frost card) |
| `upcoming` | `#A9A8C4` | Not due yet (≥ 5:1 on a frost card) |
| `partial` | `#FBBF24` + half-filled icon | Partly paid, rest still owed |
| `male` | `#60A5FA` | Male chip (also has an icon) |
| `female` | `#F9A8D4` | Female chip (also has an icon) |

Primary gradient (buttons, hero ring): `linear-gradient(135deg, #7C5CFF 0%, #22D3EE 100%)`.
Status is never shown by colour alone: each status also has an icon and a label, for colour-blind readability.
Contrast figures were measured with the frost card over an aurora blob at half strength (the brightest a card's backdrop gets). Re-check them on real screenshots in the Phase 7 accessibility pass.
Icons: one SVG icon set (Lucide), never emoji. The emoji in the sketches below are placeholders.

### Type
- **Sora** for headings and big numbers, **Inter** for body. Self-hosted via Fontsource (no third-party font requests, which suits the strict CSP). Latin subsets and only the weights used (Sora 600/700, Inter 400/500/600).
- **The ৳ sign** is not in Sora or Inter (no Bengali script), so the browser would fall back to a system font with different sizing. Self-host a one-glyph subset of Noto Sans Bengali (U+09F3, a few hundred bytes) listed after Sora/Inter, and give the ৳ its own fixed-width column in the odometer so the digits stay aligned.
- Numbers use tabular figures, so totals don't jitter while counting up.
- Scale: hero 44/48, H1 28, H2 20, body 16, caption 13.

---

## 3. Motion system (priority 1)

**Library:** Motion for React (`motion/react`, formerly Framer Motion): springs, layout animations, shared-element transitions, gestures, `AnimatePresence`. CSS handles the cheap, constant effects (aurora drift, shimmer).

### Spring presets (one source of truth: `src/ui/motion.ts`)
| Name | Settings | Used for |
|------|----------|----------|
| `snappy` | stiffness 500, damping 30 | taps, toggles, checkmarks |
| `smooth` | stiffness 260, damping 28 | cards, sheets, page changes |
| `bouncy` | stiffness 320, damping 14 | celebrations, the hero number landing |
| `gentle` | duration 0.6, ease `[0.22,1,0.36,1]` | fades, stagger children |

### Signature animations
1. **Aurora background**: 3 blurred gradient blobs drifting on 20–40 s loops (CSS transform only). Their hue shifts with the dashboard: more mint once all of last month is paid, a faint red tint when something is overdue. Paused when the tab is hidden.
2. **Liquid tab bar**: the active tab's glass "droplet" **morphs** between icons (shared `layoutId`) with a slight stretch on the way, like liquid being pulled.
3. **Page transitions**: horizontal slide plus fade between tabs, direction-aware (moving right slides left). Under 300 ms.
4. **Count-up totals**: on the first load of a session, totals roll from 0 to their value with a spring and land with a small `bouncy` scale pop. After that, switching tabs shows the final numbers at once (you opened the app to read them). Numbers animate again only when their value actually changes, from the old value to the new one (animation 15).
5. **Staggered list entrance**: rows rise 12 px and fade in, 40 ms apart, maximum 10 staggered (the rest appear together).
6. **The Paid button** (the app's signature moment, no checkboxes anywhere). Every unpaid row ends with a pill button labelled **Paid**. About 1.1 s from press to the row dissolving; the gap closes later (see "Close the gap"):
   - **Idle:** a violet→cyan gradient pill with a faked glass shine (§1: top highlight and specular streak, no `backdrop-filter`, since it sits in the content layer) and dark `on-accent` text. Every ~6 s a soft light sweep glides across it, so it feels alive. On overdue rows the rim glows coral. Its visible pill can be compact, but its tap area is at least 44 × 44 px.
   - **Press (0 ms):** the pill squishes to 94% with a `snappy` spring, and a liquid ripple spreads from your finger.
   - **Release, morph (0–250 ms):** the letters of "Paid" melt downward and fade. The pill shrinks into a perfect circle (shared-layout morph), and its rim turns mint.
   - **Fill (150–450 ms):** mint liquid rises inside the circle with a wobbling SVG wave surface, like a glass filling up.
   - **Check (350–600 ms):** a white check mark draws itself across the liquid (SVG path length), and the circle pops with a `bouncy` overshoot.
   - **Burst (400–900 ms):** a shockwave ring expands and fades, and 16 sparkles plus the money spirits launch (animation 15).
   - **Erase (700–1,150 ms):** the check holds for a beat so you see it, then the paid student's row dissolves (animation 16). Its empty slot stays where it is for now.
   - **Close the gap (safety rule):** the rows below do **not** move while you might be tapping. The slot collapses and the names below slide up only after no finger has touched the list for 800 ms, or when you leave the page. Several payments in a row close up together in one smooth move. This stops the next row's Paid button from sliding under your thumb and marking the wrong student paid.
   - **Feedback:** haptic tick on Android (`navigator.vibrate([10, 30, 20])`; iOS Safari has no vibration, so the visual carries it). An Undo toast appears for 5 s. A new payment replaces the toast, so Undo always undoes the newest one; older ones use "Mark unpaid".
   - **Partial amount:** if the amount received (long-press or ⋯ → Partial payment) is less than what's owed, the pill morphs into an amber "◑ Partial · ৳1,000 left" chip instead of the check, the row stays in the unpaid list, and only the received amount travels as spirits.
   - **If saving fails:** the button shows the morph and check straight away (optimistic), but the row is only erased once the server confirms. If the request fails, the check un-draws, the pill springs back to **Paid**, the row stays, and a red toast says "Couldn't save Rafi's payment · Retry". No spirits are queued for Home. While offline the Paid button is disabled.
   - **Double press:** the row's button ignores further presses while its own request is running. The server also treats a repeated mark-paid for the same cycle as a no-op, so nothing is ever counted twice.
   - **Multi-select:** "Mark 3 paid" uses the same animation on one larger button, and each selected row bursts in turn 80 ms apart.
   - **Reduced Motion:** the button cross-fades to the mint "✓ Paid" chip in 150 ms. No particles or coins.
   - **Built with:** Motion (`layoutId` morph, springs), SVG for the wave and check, and a small pooled particle layer animating only `transform`/`opacity` (no canvas library). Other rows' buttons stay pressable while an animation plays; only the layout freeze above holds rows in place.
7. **Overdue indicator (red flash)**: each row in the Overdue students card has a red dot that **flashes** (opacity 1 → 0.25 → 1 with an expanding red glow ring). The flash speed shows how long they've owed: 1 month = 1.2 s, 2 months = 0.9 s, 3+ months = 0.6 s, and at 3+ months the whole row gets a faint red edge glow. The dots flash for the first 6 s after Home appears, then settle to a solid red dot with a soft steady glow, so the screen doesn't nag all day (with 8–9 students, something is overdue most days). Only the dot flashes, not the text. The card's header shakes once, at most once per day (remembered on the device). The **Salary** tab icon (where you act on it) shows a small red badge with the number of overdue students. **Reduced Motion:** the dot stays solid red, no flashing or shake. All flashing stays under 3 times per second (photosensitivity safe).
8. **Shared-element student detail**: tapping a student card expands it into a full detail sheet (same `layoutId`). The avatar and name fly to their new positions.
9. **Bottom sheets**: glass sheets spring up and can be dragged down to dismiss, with velocity-based closing. When the sheet has scrolling content (a list), the drag only starts from the handle and header, so scrolling the list never closes the sheet by accident.
10. **Month picker**: a horizontal glass wheel of months with momentum scrolling and snap. The selected month glows. Changing months cross-fades the list and re-counts the totals.
11. **Gender toggle**: a segmented control whose highlight pill slides with `snappy`. The list filters with a layout animation (items leave by shrinking and fading, the rest close the gap).
12. **Lifetime reveal**: the hero total counts up, a progress ring draws itself, bars grow from 0 in stagger, and the "highest month" bar gets a crown icon that drops in with `bouncy`.
13. **Pull to refresh**: a glass droplet stretches as you pull and pops when released. The page sets `overscroll-behavior-y: contain` so the browser's own pull-to-refresh and bounce don't fight it.
14. **Login**: the glass card floats in, the password field shakes on a wrong password, and on success the card dissolves into the aurora as the dashboard fades in.
15. **Money spirits → Income this month** (plays **on Home when you return from the Salary page**, once per student whose payment changed the numbers since you last saw Home, about 1.6 s each with a 300 ms overlap, like the currency counter in a modern game):
   - **How Home knows what to replay (diff, not a queue):** the app keeps the last dashboard it showed in memory. On return it draws that old dashboard, fetches the new one, and compares them. Each student whose received-this-month total went up gets one wave carrying exactly the difference. So a payment that was undone, marked unpaid or dated to an earlier month (it doesn't change "Income this month") produces no spirits, and nothing can be shown or counted twice. If there is no old dashboard (first open, page reload), Home just shows the new numbers.
   - **Launch (0–200 ms):** a wave of 8–12 **money spirits** rises out of the student's name: small glowing wisps, each with a tiny ৳ glyph inside, a soft gold-to-mint core and a fading light trail. The name flashes gold as they leave, then starts to dissolve (animation 16), as if the name itself became the spirits.
   - **Flight (200–900 ms):** each spirit flies to the "Income this month" hero on its own curved path (a randomised Bézier arc, 40–60 ms apart), wobbling slightly and leaving a trail of sparkles. They speed up as they get close, as if pulled in.
   - **Impact (each spirit, 500–1,100 ms):** every spirit that hits bumps the hero: a squash-and-stretch punch (scale 1 → 1.08 → 0.98 → 1), a ring of light, and a short gold flash on the number. Each hit adds its share of the amount, so the number climbs in steps as the spirits land.
   - **Count-up (500–1,400 ms):** the digits roll like a slot-machine odometer (each digit spins to its new value, the tens and hundreds settling one after another), glowing gold while they move. A **"+৳3,000"** label pops up beside the number, floats upward and fades.
   - **Finale (1,400–1,600 ms):** the number lands with a `bouncy` overshoot, a shine sweeps across it, and it fades back from gold to white. The "৳X left to collect" line under it counts down to its new value, and the ring on the November card fills to match.
   - **If the hero is scrolled off-screen:** a compact glass "Income ৳…" pill slides down into the top bar and becomes the target instead, so you always see the spirits land.
   - **On the Salary page** a shorter version plays right after the Paid button: spirits fly from the row into the "collected" ring at the top. The full show is saved for Home.
   - **If the student's name isn't on Home** (for example a payment for a cycle that isn't on any Home card): the wave rises from the bottom edge above the Salary tab instead.
   - **Several payments:** if you marked 4 students paid, 4 waves launch from their 4 names in turn (oldest due first), and the hero climbs in 4 steps. More than 6: the last ones merge into one big wave so it never drags past ~5 s. A tap skips to the final numbers and still does what you tapped (it isn't swallowed).
   - **Mark unpaid / Undo:** if it changes the numbers since you last saw Home, the reverse plays in miniature: the number rolls down in red and a single grey wisp drifts back to the row. No celebration.
   - **Reduced Motion:** no spirits; the number cross-fades to its new value and "+৳3,000" appears for a moment.
   - **Built with:** a fixed overlay layer above the page. Start and end points come from `getBoundingClientRect()` of the name and the hero. Spirits are pooled DOM nodes animated with Motion keyframes along the computed arc (`transform`/`opacity` only). The odometer is one column per digit, translated vertically. Max 12 spirits, so it stays smooth on a mid-range Android.
16. **Paid name erased, list closes up** (runs while the spirits are flying):
   - **Dissolve upward (0–450 ms):** the paid row floats up about 16 px while it fades out, softens with a light blur, and shrinks a little (scale 0.96). The letters of the name break apart one by one from left to right into glowing dust that drifts upward and fades. It reads as the name turning into spirits, not just disappearing.
   - **Collapse:** the empty slot shrinks to zero with a `smooth` spring. On Home this follows the dissolve straight away (Home has no buttons to mis-tap). On the Salary page it waits for the layout freeze in animation 6 (no touch for 800 ms).
   - **Push up:** the names below slide up into the freed space with a layout animation, staggered 30 ms each from top to bottom, with a tiny overshoot so the list settles like liquid rather than snapping.
   - **Paid list:** the student isn't deleted. A collapsed "✓ Paid (4)" line at the bottom of the card counts up by one with a pop. Tapping it expands the paid students, each with a mint "✓ Paid · 20 Dec" chip and a "Mark unpaid" option.
   - **Undo / Mark unpaid:** the row condenses back out of dust into its original position, and the names below slide down to make room.
   - **Reduced Motion:** the row fades out in 150 ms and the list closes up with no stagger.
   - **Built with:** Motion `AnimatePresence` (`mode="popLayout"`) exit animation for the row plus `layout="position"` on the list items (position only, so text is never stretched). The letters are split into spans only during the exit, marked `aria-hidden`, so normal rendering stays light and screen readers aren't read letter by letter.

### Motion rules
- Animate **only `transform` and `opacity`** (and `filter` sparingly) to keep 60 fps.
- Every interaction responds within 100 ms. No animation blocks input: you can tap through any transition.
- **Layout freeze:** lists that hold buttons never move rows while a finger is on them, or for 800 ms after the last touch (animation 6). A tap must always land on the row you aimed at.
- **Reduce Motion** (`prefers-reduced-motion`, or the **Reduce motion** switch in Settings): springs become 150 ms fades, no particles, no aurora drift, no pulsing. Overdue keeps its red colour and icon.
- **Alarm budget:** at most one moving warning per screen at a time, and no warning loops forever (flashing dots settle after 6 s, the header shake is once a day).
- Performance budget: under 200 KB of JS gzipped on first load. Use Motion's `LazyMotion` with `m` components (the full `motion` component alone is ~34 KB). Test on a **real** mid-range Android phone as well as Chrome DevTools with 4x CPU throttling: throttling slows the CPU but not the GPU, and blur cost is on the GPU. Target: 60 fps on Home with the aurora moving.

### Animation control system (all 16 ship, kept cheap)
All 16 signature animations are kept. They stay smooth because they're built from a few shared engines, and one small conductor decides what runs, when, and at what quality.

**1. One conductor: `MotionDirector`** (`src/ui/motion/director.ts`, a tiny store, no library). Every heavy sequence asks it before starting. It knows the quality tier, the Reduce motion setting and what's currently playing.
- **Heavy sequences** (the Paid burst, money spirits, full-screen celebration, Lifetime reveal, auto-end dissolves) go into one queue, ordered by priority: something you just pressed first, then the Home replay, then ambient extras (celebration, header shake). Only one heavy sequence runs at a time, so they never pile up and stutter.
- **Light animations** (taps, toggles, the tab droplet, sheets, page slides) never queue. They always respond within 100 ms.
- "Tap to skip" jumps whatever's queued straight to its final state.

**2. Five shared engines instead of 16 separate builds**

| Engine | What it is | Powers |
|--------|-----------|--------|
| Springs + layout | Motion `m` components and the presets in `motion.ts` | 2 tab droplet, 3 page transitions, 8 shared-element detail, 9 sheets, 10 month wheel, 11 gender toggle, 13 pull-to-refresh stretch, dialogs growing from their button |
| `AnimatedNumber` | one component, count-up or odometer mode | 4 count-up, 12 Lifetime hero, 15 hero climb, countdowns, the Adjust roll-down |
| `Dissolve` | turns an element into rising dust, and reverses it for Undo | 16 paid-name erase, Students End and auto-end, overdue month names on Home, 14 login card dissolving |
| `ParticleLayer` | one fixed overlay with a pool of reusable DOM nodes | 6 sparkles and shockwave, 15 money spirits, celebrations, the Lifetime crown sparkle, "Welcome back", the Add-student fly-in |
| CSS keyframes | runs on the compositor, no JavaScript per frame | 1 aurora drift, 7 overdue dot flash, the Paid light sweep, skeleton shimmer |

Each later animation is mostly choreography (timings and paths) on top of these engines, not new rendering code.

**3. Budgets the director enforces**
- At most **40 particles** alive across the whole app. The pool is created once and reused, so nothing is allocated mid-animation.
- One heavy sequence at a time; at most 3 real-glass surfaces (§1).
- **Ambient loops pause** while a heavy sequence plays, when they're scrolled off-screen (`IntersectionObserver`) and when the app is in the background (`visibilitychange`). This covers the aurora, dot flashing and light sweeps.
- The Paid light sweep runs only on visible rows, staggered so no more than 2 sweep at the same moment.

**4. Quality tiers (adaptive; no animation is removed)**
- **Full:** everything exactly as specified above.
- **Lite:** the same 16 animations with the same choreography and timings, but lighter. Half the particles (6 spirits, 8 sparkles). The name dissolves as one word instead of letter by letter. No SVG refraction. 2 aurora blobs instead of 3. Blur 8 px.
- **Reduced:** the Reduce Motion fallbacks already defined for each animation.
- **How the tier is picked:** the director times about 60 frames of the first entrance animation (`requestAnimationFrame`), helped by `navigator.hardwareConcurrency` and `deviceMemory` hints. If the median frame takes longer than 20 ms, it picks Lite. It can also step down mid-session if a heavy sequence drops frames, and then stays down until the app restarts.
- Settings → **Animation quality: Auto / Full / Lite** lets you override it.

**5. Load heavy code later.** The particle, spirits-path, letter-splitter, celebration and chart-reveal code loads with dynamic `import()` once you're logged in and the browser is idle (`requestIdleCallback`). First load stays under 200 KB. If one is triggered before it has loaded (rare), it plays its Reduced version that one time instead of making you wait.

**6. Per-frame rules**
- Only `transform` and `opacity` change per frame. Particles move with `translate3d`.
- `will-change` is added only while an element animates and removed afterwards. Leaving it on permanently wastes GPU memory.
- Start and end points are measured once per wave with `getBoundingClientRect`, all reads before any writes, so there's no layout thrashing. Each spirit's arc is computed once at launch, not every frame.
- No React state updates per frame. Motion values and the Web Animations API drive the DOM directly, so React re-renders only when an animation starts and ends.

**7. Build order** (all 16 ship; this is an order, not a cut list)
- **Stage A, engines:** presets, `AnimatedNumber`, `Dissolve`, `ParticleLayer`, and the director with its tiers.
- **Stage B, signature:** 6 Paid, 16 erase, 15 money spirits, 4 count-up, 7 overdue indicator.
- **Stage C, navigation feel:** 2, 3, 8, 9, 10, 11.
- **Stage D, the rest:** 1 aurora tint, 12 Lifetime reveal, 13 pull-to-refresh, 14 login, celebrations.

**8. Debug view.** `?motion=debug` shows an overlay with fps, the current tier, live particle count and the queue. E2E tests switch animations off with `skipAnimations` (§10).

---

## 4. Navigation and layout

```
┌───────────────────────────┐
│  Top bar (glass, slim)    │  title · month chip · settings icon
│                           │
│   HERO (big number/ring)  │
│                           │
│   Content cards (frosted) │
│   ...                     │
│                           │
│  ┌─────────────────────┐  │
│  │ 🏠   👥   ✓    ∞    │  │  floating liquid-glass tab bar
│  │Home Stud. Sal. Life │  │  icons with text labels
│  └─────────────────────┘  │  (sits above the safe area)
└───────────────────────────┘
```
Tabs: **Home · Students · Salary · Lifetime**, each with an icon and a short text label. Settings opens from the top-bar icon.
Badges: **Students** shows how many students need Continue/End; **Salary** shows how many students are overdue. Home has no badge (you're already looking at it).
Primary actions sit in the bottom half of the screen (thumb zone). Touch targets are at least 44 × 44 px. Respects `env(safe-area-inset-*)` for notches and home bars. Uses `100dvh`.

---

## 5. Screens

### 5.1 Login
Centred glass card on the aurora: app logo mark, one password field, a gradient "Unlock" button. Nothing else visible.
- A hidden username field (`autocomplete="username"`, fixed value) sits before the password field (`autocomplete="current-password"`), so iPhone Keychain and Android password managers offer to save and fill the password.
- Wrong password: the field shakes and says "Wrong password". After 5 failures: "Too many tries. Try again in 14 min" with the time counting down, and Unlock disabled until then.
- Session expired while using the app: you land back here with "Signed out, please unlock again", and after unlocking you return to the page you were on.

### 5.2 Home
```
 Good evening ✨                  ⚙
 December 2026

        ৳ 18,000                    hero: INCOME THIS MONTH (odometer, gold glow)
     income this month
     ৳19,000 left to collect        (small line, no progress bar)

 ┌ 🔔 Update status (2) ─────────┐   only when someone needs Continue/End
 │ Rafi · November done  ⏳ 3 days│   tap → Students page
 │ Mim  · November done  ⏳ 1 day │   last day: red
 └──────────────────────────────┘

 ┌ ⚠ Overdue students (1) ──────┐   red-tinted frost card, only if any exist
 │ 🔴 Tanvir          ৳12,000   │   dot flashes fastest (3+ months), then settles
 │    4 months overdue          │   big number, always visible
 │    Aug · Sep · Oct · Nov     │
 └──────────────────────────────┘
   only students past the 10-day grace window (Mim's November is
   still in grace, so she is amber in the November card, not here).
   no tap needed to see anything; no Paid buttons on Home.
   tapping a row opens Salary → Unpaid with that student's rows highlighted

 ┌ This month · December ───────┐   tuitions that have a December cycle
 │ ● Nusrat   ♀   ৳3,500        │   (Rafi and Mim join after you press
 │ ● Tanvir   ♂   ৳3,000        │    Continue for them)
 │ ...                          │
 └──────────────────────────────┘

 ┌ November · collecting ───────┐
 │  ◔ ring: ৳15,000 of ৳25,000  │   ring fills with collected share
 │ ! Tanvir      ৳3,000  Overdue│   red
 │ ◷ Mim         ৳2,500  Due    │   amber, inside the grace window
 │ ◑ Nusrat ৳2,000 of ৳3,500    │   amber, "Partial · ৳1,500 left"
 │ ○ Arif        ৳3,000  Upcoming│
 │ ✓ Paid (4) ▸       ৳13,000   │   Rafi, Sadia, Imran, Joya
 └──────────────────────────────┘
```
How the sample numbers add up: November expects ৳25,000 (Tanvir 3,000 + Mim 2,500 + Nusrat 3,500 + Arif 3,000 + the four paid 13,000) and has collected ৳15,000 (13,000 + Nusrat's 2,000). Income this month is ৳18,000: that ৳15,000 plus ৳3,000 an older student paid in December for an earlier month. Left to collect is ৳19,000: November's remaining ৳10,000 plus Tanvir's Aug–Oct ৳9,000.
**Home has no Paid buttons.** You mark payments on the Salary page. When you come back to Home, each newly paid student's money spirits fly from their name up into the hero (animation 15) while the name dissolves upward and the names below slide up into its place (animation 16). Paid students move to a collapsed "✓ Paid (n)" line at the bottom of the card.
Order inside last month: Overdue → Due → Partial → Upcoming → Paid, so the problems come first. A cycle whose amount was adjusted to ৳0 shows as "Waived" in the Paid group.
Card order under the hero: Update status (only when needed), then Overdue students, then This month, then last month.
On return to Home, an overdue student you marked paid on the Salary page gets the same treatment: spirits fly from the name to the hero, the paid month's name (e.g. "Aug") dissolves out of the month list, the "4" rolls down to "3" on the odometer, and the total owed counts down, and when the last month is paid the student's row dissolves (animation 16). When the card empties, it morphs into the mint "No overdue students 🎉" line with a small sparkle.

### 5.3 Students
```
 Students                 December 2026 ▾
 [ All · ♂ 5 · ♀ 4 ]

 ┌ December list (highlighted frost) ───────┐
 │ R  Rafi   ♂ ৳3,000                       │
 │    November done · 14 Nov – 13 Dec       │
 │    ⏳ auto-ends in 3 days                 │
 │               [Continue to Dec]  [End]   │
 │ N  Nusrat ♀ ৳3,500                       │
 │    December cycle · 4 Dec – 3 Jan        │
 │                                  [End]   │
 │ ...                                      │
 └──────────────────────────────────────────┘

 ┌ Add student ─────────────────────────┐
 │      [ ✦ New ]        [ ↺ Old ]      │
 └──────────────────────────────────────┘
```
- **Month list box:** a brighter, violet-rimmed frost card (faked frost, §1) so it reads as the main thing on the page. Rows show an avatar initial on a gradient, name, gender icon and salary.
- **Month on every row:** each row shows its cycle month and dates under the name, so it's always clear which month you are deciding on.
- **Continue / End buttons:** they appear only when a student's cycle has completed. The buttons slide in from the right with a spring, and the row gets a soft violet "needs you" glow. While a cycle is still running, the row shows only End. **Continue** (mint gradient pill, named with the next month, "Continue to Dec"): on tap, the pill fills with light, the month label flips like a calendar page from "November done" to "December cycle", the countdown fades out and the buttons collapse back to a single End. End is a coral outline pill.
- **Countdown:** "auto-ends in N days" ticks with the odometer. On the last day it turns red and the row's glow pulses gently.
- **Auto-ended:** the next time you open the app, auto-ended students dissolve from the list one by one (animation 16), and a toast says "Rafi auto-ended (no update for 5 days) · Bring back", where Bring back opens the Old dialog with them pre-selected.
- **Ending after a completed cycle:** tapping End flips the row over (3D card flip, `smooth`). Its back is the same height as the front and shows "End after November?" with **Confirm** / **Cancel**, so the flip never changes the row's size.
- **Ending partway through a cycle:** there's more to choose, so instead of a flip the row stretches into a glass bottom sheet (shared-element morph from the row). It shows an end date chip (today), and two big choices: **Take amount** (number field with the pro-rated figure shown for reference) and **Let go free** (a soft feather drifts up when chosen). Then **Confirm** / **Cancel**; Cancel shrinks the sheet back into the row.
- **After Confirm (either way):** the row dissolves upward into dust (same effect as animation 16), the rows below slide up, and the "Old" button glows briefly as the student "flies" into it (a small avatar arcs down into the button).
- **Add student, New:** the dialog grows out of the New button (shared-element morph from the button into a centred glass dialog, with the background blurring and dimming). Fields: start date (defaults to today), name, class, address, gender (a sliding ♂/♀ toggle), salary (number pad). The **Add** button is disabled until the required fields are valid. On Add, the dialog shrinks into a glowing card that flies into the month list, and the list opens a gap for it with a spring.
- **Add student, Old:** the dialog grows out of the Old button. It shows a search box and a list of ended students (avatar, name, class, last salary, "ended Mar 2026"). Tap one to select it (it lifts and gets a glowing rim), then **Add**. Below the list, a small line: "Starts today · ৳3,000 · change". On Add, the selected avatar flies from the dialog into the month list, with a "Welcome back" sparkle.
- **Edit a student:** each row has a small **⋯** button (44 px tap area) that opens the edit dialog (class, address, salary from a month onward), using the same grow-from-source animation. Long-pressing the name is a shortcut for the same thing.
- Dialogs close by tapping outside, the ✕, or swiping down from the dialog's header, and shrink back into the button they came from. Focus moves into the dialog when it opens, stays inside it, and returns to the button it came from when it closes.
- **Plan next month banner:** in the last 5 days of a month, a slim violet banner above the list says "Plan next month · 2 students will need Continue soon".
- Number entry (salary, Take amount, partial amounts) uses the phone's own number keyboard (`inputmode="numeric"`), not a custom keypad.

### 5.4 Salary
- Segmented control at the top: **By month · Unpaid**.
  - *By month*: month wheel, defaults to **last month**.
  - *Unpaid*: every unpaid or partly paid cycle from any month, oldest first, each row showing the student, the month and where it stands: "due in 4 days" (grey), "due · 3 days left in grace" (amber), "Partial · ৳1,000 left" (amber) or "51 days overdue" (red). Pressing its Paid button plays the paid animation and removes it from the list; the count on the segment shrinks with a spring.
- Multi-select, to mark several months for **one student** paid at once: tap **Select** in the header (or long-press a row), then tap rows. Only that student's rows stay selectable; the others dim.
- Hero: progress ring for the selected month, e.g. "৳15,000 collected · ৳10,000 left" for November.
- Rows: a **Paid** button on each unpaid row (animation 6), plus a small **Adjust** chip with a faked glass shine beside the amount (44 px tap area). Every row shows its month and dates under the name, e.g. "November salary · 14 Nov – 13 Dec", including in the Unpaid list.
- **Adjust sheet:** a glass bottom sheet with the regular salary at the top, two big options, **Half** and **Custom** (number pad), and reason chips: Absent · Exams · Other. Saving it makes the row's amount roll down on the odometer (৳3,000 → ৳1,500), and a violet "Adjusted · Exams" tag pops in under the name with a `bouncy` spring. The regular amount stays visible, struck through in small text. "Reset to ৳3,000" rolls it back up.
- After an adjustment, pressing **Paid** pays the adjusted amount, so the spirits carry ৳1,500 and Income this month rises by exactly that.
- Each row's **⋯** button opens: **Partial payment** (amount, date received, note), **Adjust**, and for paid rows **Mark unpaid**. Long-pressing the Paid button is a shortcut to Partial payment. Tapping a paid row's chip also offers "Mark unpaid".
- If the date received is in an earlier month, the payment counts toward that month's income, so "Income this month" on Home doesn't change (and no spirits play for it).
- A cycle adjusted to ৳0 settles itself: no Paid button, just a grey "Waived · Exams" chip. It moves to the Paid group without spirits.
- Toast with **Undo** for 5 s after every change (the newest change replaces the toast).
- Long-press is never the only way to do anything; rows set `-webkit-touch-callout: none` and `user-select: none` so iPhone doesn't pop up text selection on a long-press.
- When everything is paid: a full-screen sparkle celebration (once per month) and the aurora shifts to mint.

### 5.5 Lifetime
- Hero: lifetime income with count-up and a drawing ring.
- Stat tiles in a 2 × 2 grid: total students · male · female · best month.
- 12-month bar chart (hand-built SVG, no chart library), with a crown on the best month. Bars are by **month earned** (the cycle's month), labelled "by month earned", so a month's bar can differ from what Home showed as "Income this month" (money received in that month).
- "Income by student" ranked list with thin gradient bars.
- Extra tiles: outstanding dues, average per month, longest-running tuition.
- When imported history exists, a small note under the hero: "Includes imported history from Jan 2022".

### 5.6 Settings
A list on a frost card: grace window, currency, **Reduce motion** and **Reduce transparency** switches (each: Follow system / On / Off), **Animation quality** (Auto / Full / Lite), change password, export JSON, **Import history**, **Remove imported data** (asks for confirmation and says how many records it will delete), sign out everywhere, app version.
- **Import history:** a sheet with a large paste box → **Preview** → a summary (students, periods, months, total income) and a list of row errors with the row number and reason → **Confirm**. Confirm is disabled while there are errors. On success the totals count up and a toast says "Imported 214 months".

---

### 5.7 History entry page (`tools/history-entry.html`)
- One scrolling page on the aurora background: title "Tuition history", the form in a frost card, then three stat tiles (students · periods · income), the added-entries card, and the CSV output card after Done.
- Gender uses the same sliding segmented pill as the app (violet→cyan for male, pink→violet for female).
- Once both months are valid, the range appears as month chips; tapping one turns it coral ("not paid").
- **Add:** the form card gives a mint glow pulse, the new entry card rises in with a spring, and the totals update. **Add another period** scrolls back up to the form with the student's details filled in.
- **Done:** the CSV card slides in, and Copy confirms with a toast.
- Reduced Motion turns off all of the above animations.

## 6. States
- **Empty:** a friendly illustration plus one clear action. Home and Students: "Add your first student". Salary → Unpaid: "Everything's collected 🎉". A past month with no students: "No tuitions in March 2026". Lifetime with no payments: "Your income will show up here".
- **Loading:** shimmer skeletons in the same shape as the content (no spinners).
- **Error:** a red toast with a retry button. Form fields show inline messages next to the field.
- **Payment failed to save:** the optimistic animation rolls back on that row (animation 6) and the toast names the student.
- **Offline:** a thin banner, "You're offline, changes are paused". Paid, Adjust, Continue, End and Add are disabled while offline.
- **Signed out / session expired:** back to Login with a message (§5.1).
- **Partial / Waived:** amber "◑ Partial · ৳X left" and grey "Waived" chips, defined in §5.2 and §5.4.

---

## 7. Accessibility
- Text contrast at least 4.5:1 on every surface. Measured values are in §2; text on gradient, mint and amber buttons is dark (`on-accent`). Re-check on real screenshots in Phase 7.
- Status uses icon + label + colour.
- Every gesture has a tap alternative: long-press → the ⋯ button or the Select button; swipe to close → ✕; drag a sheet → tap outside.
- The Paid button has an accessible name such as "Mark Rafi's November salary paid", and a polite `aria-live` region announces the result ("Rafi's November marked paid. Undo available").
- Animated numbers: the odometer digits are `aria-hidden`, with a visually hidden copy of the full number. `aria-live` announces only the final value once the animation settles, never each step.
- Dialogs and sheets: focus moves in, stays in, and returns to the button that opened them. Esc closes them.
- Visible focus ring (cyan) for keyboard use. Semantic buttons and labels.
- In-app **Reduce motion** and **Reduce transparency** switches (§5.6), because iPhone Safari doesn't pass the OS Reduce Transparency setting to web pages.
- The 5 s Undo isn't the only way back: every paid row can be marked unpaid at any time.

---

## 8. Component list (build order)
`AuroraBackground` · `GlassSurface` (real `backdrop-filter`, controls only) · `FrostCard` (faked frost, no `backdrop-filter`) · `TabBar` · `TopBar` · `AnimatedNumber` (one component: plain count-up or odometer mode) · `ProgressRing` · `MonthWheel` · `SegmentedControl` · `StatusChip` · `StudentRow` · `PaidButton` · `BottomSheet` · `Toast` · `BarChart` · `Skeleton`

Animation engines (§3, Animation control system): `MotionDirector` · `Dissolve` · `ParticleLayer` (`SparkleBurst`, `MoneySpirits` and the celebrations are built on it).

Shared hooks: `useLayoutFreeze` (holds list layout while touched, animation 6) and `useDashboardDiff` (old vs new dashboard for the replay, animation 15).

Each one is built once, with its motion preset, then reused on every page.

---

## 9. PWA
Installable to the home screen (manifest, maskable icons, theme colour `#07061A`). It opens full-screen without browser bars, which is what makes the glass UI feel like a native app.
The service worker caches only the app shell (HTML, JS, CSS, fonts, icons). It never caches `/api` responses, so your money data isn't stored on the phone outside the live session.

---

## 10. UI testing
- **E2E (Playwright, mobile viewport):** run with Motion's `MotionGlobalConfig.skipAnimations = true` so tests check results, not timings. Run once more with `reducedMotion: 'reduce'` to check every fallback.
- **Cases:**
  - Double-tap Paid → one payment.
  - Paid, then Undo while the animation is still running → cycle unpaid, no spirits on Home.
  - API fails mid-animation (mock a 500) → row restored, red toast, no spirits.
  - Tap the next row's Paid within 800 ms of the first → the right student is paid (layout freeze).
  - Partial payment → amber chip, row stays, Home rises by the partial amount only.
  - Backdated payment → Home's "Income this month" unchanged, no spirits.
  - Session expires during a replay → Login, then back to Home with correct numbers.
  - Offline → action buttons disabled, banner shown.
- **Unit:** `useDashboardDiff` (which waves to play for a given old/new pair), `useLayoutFreeze`, and `MotionDirector`: queue priority, one heavy sequence at a time, the 40-particle cap, stepping down a tier on slow frames, and skip jumping to final state.
- **Accessibility:** `axe` checks on every page; keyboard-only walk through Paid, Adjust, End and Add.
