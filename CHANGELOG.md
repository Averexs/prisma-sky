# Changelog

All notable changes to Prisma Sky. Versions follow [semantic versioning](https://semver.org/): new features bump the middle number, fixes bump the last one.

Docker images are published for every version, e.g. `ghcr.io/averexs/prisma-sky:1.3.0`. `:latest` always points to the newest one.

## 1.17.0 — 2026-12-12

### Added
- **Windows installer.** Download `PrismaSkySetup.msi` from the release to run the Prisma Sky server on a Windows 10 or 11 PC, without Docker.
  - It comes with everything it needs and runs Prisma Sky as a Windows service that starts with the PC.
  - It adds Start menu shortcuts.
  - Data lives in `C:\ProgramData\Prisma Sky` and is never removed by updates or uninstalls.
- **🪟 Windows settings in the admin console** (Windows installs only). Change these straight away, with no reinstall or restart:
  - the admin password;
  - keeping the PC awake while plugged in;
  - the port.
- The firewall rule (home network only) and the Start menu links follow the port. If port 8080 is taken, Prisma Sky uses the next free one.
- On a Windows install, the admin console also shows the address to open on tablets, and an **Update** button when a newer version is out.
- Windows installs use the PC's own time zone, and Microsoft Edge for recipe sites that need a browser.
- The Docker image is unchanged.

## 1.16.4 — 2026-12-11

### Changed
- A family member's **Birthday** box in the admin console takes the date as mm/dd/yyyy, whatever your browser's language. Before, it used the browser's built-in date picker, which formats dates its own way. The slashes are added as you type, so 07041985 becomes 07/04/1985. A date that doesn't exist, like 02/30/1990, is flagged and not saved.

## 1.16.3 — 2026-12-11

### Changed
- The family members list in the admin console shows birthdays as mm/dd/yyyy (for example 03/12/1988) instead of 1988-03-12.

## 1.16.2 — 2026-12-11

### Fixed
- **Sleep now follows the server's time zone.** Each screen used to decide when to sleep by its own clock. A screen set to a different time zone, such as a Raspberry Pi left on UTC, missed its sleep time. Screens now follow the server's clock (the `TZ` in docker-compose). The same goes for the automatic dark mode. If the server has no `TZ`, screens keep using their own clock as before.
- **Admin → Sleep & screensaver shows the clock that decides sleep.** It shows the server's time and time zone, and whether the dashboard is asleep or when it will sleep. It warns if the server has no time zone, or if the server's time doesn't match your computer's.
- The Raspberry Pi kiosk installer sets the Pi's time zone to match the server's.
- The dashboard started a new camera-refresh timer every 8 seconds without stopping the old ones. After a day it was running thousands of them, which slowed down weaker screens like a Raspberry Pi 3. It now runs one timer.

## 1.16.1 — 2026-12-11

### Fixed
- The edges of the drawing pad were hard to see, because its white canvas blended into the white panel and the tools above it. The tools now sit in their own gray strip, and the canvas has a clear border and a soft shadow.

## 1.16.0 — 2026-12-11

### Added
- **Drawn notes.** Tap **✏️ Draw** on the Message board widget to doodle a note with your finger.
  - The drawing pad has nine colors, three pen sizes, an eraser, Undo and Clear.
  - Pick who it's from and tap **Post**, and the drawing appears on the board. Tap it to see it full size.
  - It works with touch on iPads and Raspberry Pi touchscreens, and with a mouse.
  - Drawings are saved as small images with your photos. They're removed when the note is deleted.
  - The admin console's message list shows a preview of each drawing.

## 1.15.4 — 2026-12-11

### Fixed
- The on-screen keyboard's **Hide** tab stayed visible at the bottom of the screen after the keyboard closed, until the page was reloaded. The keyboard now slides fully off screen, tab included.

## 1.15.3 — 2026-12-11

### Fixed
- The on-screen keyboard typed every letter twice on some Raspberry Pi touch monitors. These monitors also act as a mouse, so each tap arrived as a touch and as a mouse click. The keyboard now ignores the mouse click that comes right after a touch. A real mouse still works.

## 1.15.2 — 2026-12-11

### Fixed
- The dimmer panel (and other pop-up panels) briefly faded when you touched something in them that isn't a button. For example, starting to drag a light's dimmer made the whole panel see-through for a moment. Touching the dark backdrop or anything on top of it no longer fades the panel, and buttons still dim while pressed.

## 1.15.1 — 2026-12-11

### Fixed
- The mouse pointer could stay visible on Raspberry Pi touch monitors, because those often report themselves as a mouse too. The dashboard now hides the pointer on any screen with touch, and it comes back if a real mouse is moved. Add `?cursor=hide` or `?cursor=show` to the dashboard address to force either one on a screen, or `?cursor=auto` to go back to automatic.
- The Raspberry Pi kiosk installer (`extras/raspberry-pi-kiosk/install.sh`) now also hides the pointer for the whole screen, including while the page loads. It does this with `unclutter`, which it installs if needed. Use `--show-cursor` to keep the pointer.

## 1.15.0 — 2026-12-11

### Added
- **Smooth live video for Frigate cameras.** Through Home Assistant, Frigate cameras only send a couple of snapshots a second, so live view was choppy. A new optional setting under **Admin → Smart Home → Smooth live video** takes the address of go2rtc, which is built into Frigate (for example `http://192.168.1.4:1984`).
  - With it set, screens that can play video get full, smooth video straight from Frigate. That covers desktop browsers, the Raspberry Pi and newer iPads.
  - **Check** lists the streams go2rtc offers. You can pick a stream for each camera, such as a smaller sub-stream for a Raspberry Pi 3.
  - Old iPads keep using Home Assistant's stream.

### Fixed
- Live view no longer falls behind on slow screens. Some screens can't keep up with the stream, such as a Raspberry Pi 3, where the picture could end up 10 seconds behind. The server now skips frames for them, so they always show the newest picture. Frames are also shrunk to the size of the screen before they're sent.

## 1.14.0 — 2026-12-11

### Added
- **Smart Home follows your Home Assistant layout.** For dashboards that use Home Assistant's sections view (the default), the Smart Home tab now copies the layout:
  - Sections sit side by side, as many as fit the screen, up to the view's maximum number of columns. Sections set to span several columns keep that width.
  - Each card keeps the width and height set on its **Layout** tab in Home Assistant. For example, a camera set to half width and 2 rows tall is the same size and shape in Prisma Sky.
  - Stacks and grid cards share their space the way they do in Home Assistant, and narrow cards show their icon above the name.
  - On a phone, sections stack in one column.
- Camera cards from the Advanced Camera Card (formerly the Frigate card) now appear as cameras.

### Changed
- Dashboards that don't use sections keep the previous layout.

## 1.13.1 — 2026-12-11

### Changed
- The menu on the left side of the dashboard is about 20% narrower, with slightly smaller icons and labels, which gives the pages more room. The bottom menu in portrait and on phones is unchanged.

## 1.13.0 — 2026-12-11

### Added
- **Live camera view.** Tapping a Home Assistant camera on the Smart Home tab or widget now opens live video (marked ● LIVE) instead of a snapshot. It works with any camera in Home Assistant, including Frigate cameras, and plays on old iPads and Raspberry Pi screens. The stream stops when the view is closed or the screensaver starts. If a camera can't stream, the view falls back to a snapshot every 2 seconds. Camera tiles still show snapshots that refresh every few seconds, to keep the load light.

## 1.12.0 — 2026-12-10

### Added
- **Raspberry Pi touchscreens.** Prisma Sky now works as well on a touch monitor with a Raspberry Pi (FullPageOS) as on an iPad.
  - **On-screen keyboard:** tapping a text box on a touchscreen without a keyboard brings up a built-in keyboard with letters, numbers and symbols. It works on the dashboard and in the admin console, including the password box. Return adds the item, saves or signs in, and the page moves up so the text box stays visible. It turns on automatically for touchscreens that aren't iPads or phones and steps aside when a real keyboard is used. Set it to Automatic, Always or Never under Admin → Settings, or per screen with `?keyboard=on` / `?keyboard=off` in the address.
  - **Turn the screen off at night:** a new sleep option, **Turn the screen off**, works with a small display helper for the Pi. At bedtime it powers the monitor off; a touch wakes it for a few minutes (adjustable); in the morning it turns back on; and during the day the screen never blanks on its own.
  - **One-command kiosk setup:** `extras/raspberry-pi-kiosk/install.sh` points FullPageOS at your dashboard and installs the display helper.
- New guide: [Raspberry Pi touchscreen](https://prisma-sky.com/guides/raspberry-pi/).

### Changed
- Large screens scale properly: 1440p and 4K monitors now grow the layout like a 1080p one (previously the scaling stopped at 1.8×).
- On touch-only screens, long presses no longer open the browser's menu, pictures can't be dragged around, and the mouse pointer is hidden.

## 1.11.1 — 2026-12-10

### Fixed
- The dimmer's percentage was hard to read or invisible when the light was near 100%, especially with the dark theme (light text on a yellow fill). The label now switches to dark or white text, based on how bright the light's color is, whenever the fill reaches it. The bar also has a clearer outline on dark backgrounds.

## 1.11.0 — 2026-12-10

### Added
- **Light dimmer, Home Assistant style.** On Smart Home tiles, in the tab and the Home screen widget, tapping the **icon** of a light opens a tall dimmer you drag up and down. You can also tap anywhere on it to jump to that brightness, and dragging to the bottom turns the light off. Color bulbs also get color swatches. Fans get the same control for speed. Tapping the rest of the tile still turns the device on or off.

### Changed
- The ⋯ button on light and fan tiles was replaced by tapping the icon.

## 1.10.0 — 2026-12-09

### Added
- **Widgets auto-size to their grid box.** Make a widget bigger in the Home layout editor and its text, icons and spacing grow with it; make it smaller and they shrink. Compact widgets such as Weather, Month calendar, Text and Family grow to fill their box. List widgets (Agenda, Chores, Lists, Meals, Countdowns, Smart Home) grow in proportion to their size, shrink a little before they start scrolling, and never cut off their title. The clock already sized itself and is unchanged.
- Each widget has an **Auto-size to fit the widget** option (on by default) and a **Size** setting for a fixed size when auto-size is off.

## 1.9.0 — 2026-12-09

### Added
- **Photos for family members.** In Admin → Family, edit a person and choose **Choose photo**. The photo replaces their emoji everywhere on the dashboard: chore chart, calendar, rewards, stars and pickers. It's cropped to a circle around the face automatically and resized small so old iPads stay fast. **Remove photo** goes back to the emoji.

## 1.8.0 — 2026-12-09

### Added
- **Smart Home (Home Assistant).** A new 💡 Smart Home tab and Home screen widget for your Home Assistant devices: lights (brightness and color), switches, fans, thermostats, locks, garage doors, blinds, scenes, scripts, media players, vacuums, sensors, door and motion sensors, people, and camera snapshots.
  - Set it up in **Admin → Smart Home** with your Home Assistant address and a long-lived access token. The Smart Home tab turns on automatically once connected.
  - **Use a Lovelace dashboard as the layout:** make a dashboard for Prisma Sky in Home Assistant and pick it. Views become tabs, headings become groups, cards become tiles, and edits in Home Assistant appear on the tablet within seconds. Or pick devices and groups in the admin console instead.
  - Live updates: changes made anywhere show on the tablet within a second or two. When Home Assistant restarts, the layout stays up with a notice and reconnects by itself.
  - The token stays on the server; the tablet can only control the devices on its layout.
  - Optional parent PIN for unlocking doors, opening garage doors and gates, and disarming the alarm.
  - Tiles are drawn by Prisma Sky, so they're fast on old iPads and adapt to the iPhone layout.

## 1.7.1 — 2026-12-09

### Fixed
- **Sharper photos for imported recipes.** RecipeSage free accounts only keep a small 200×200 copy of each photo, so imported photos looked blurry. When a photo in the file is small (or missing) and the recipe links to its original website, Prisma Sky now downloads the full-size photo from that page instead. This happens automatically in the background during an import.
- New **✨ Get sharper photos** button under Admin → Recipes → Import from another app fixes recipes you've already imported. Recipes without a website link keep their original photo.

## 1.7.0 — 2026-12-09

### Added
- **Import recipes from other apps.** Bring in a JSON-LD export file from RecipeSage (Settings → Export Recipe Data → JSON-LD), Tandoor, or any app that writes schema.org recipes. A file can hold one recipe or thousands.
  - On the iPad or iPhone: **＋ Add → 📁 Import recipes from another app**. In the admin console: **Recipes → Import from another app** (choose a file or drag it in).
  - A preview shows how many recipes were found and which ones you already have (those are skipped unless you choose otherwise) before anything is saved.
  - Ingredients, steps, section headings, servings, times, tags/labels, notes, source and link all come across. Photos download in the background; any that can't be downloaded are skipped.
- **Export recipes as JSON-LD.** Admin → Recipes downloads every recipe in the same format, and each recipe has an ⬇️ Export button. RecipeSage, Tandoor and Prisma Sky can all import the file.

## 1.6.0 — 2026-12-09

### Changed
- **Photos tab is now a grid** of all your photos. Tap one to open it full screen.
- **Full view:** ‹ and › buttons for the previous and next photo (it wraps around at the ends), "3 of 24" counter, captions, and an ✕ button that returns to the grid where you left off. Swipe left/right on iPad and iPhone, or use the arrow keys and Esc on a computer. Tap the photo to hide or show the buttons. The ▶ Slideshow button is still at the top of the grid.

### Added
- Small thumbnails are made for the grid (when photos are uploaded, and automatically for photos you already have), and they load as you scroll, so large collections stay smooth on old iPads.

## 1.5.1 — 2026-12-09

### Added
- Admin login screen: a **"← Back to dashboard"** button.
- When the admin console was opened from the dashboard (⚙️ Settings) or as a home-screen app, the login screen returns to the dashboard after **30 seconds** without typing, with a visible countdown. Typing or tapping restarts it; signing in stops it. Opening the admin directly in a computer's browser is unaffected.

## 1.5.0 — 2026-12-09

### Added
- **⚙️ Settings button** in the dashboard's menu that opens the admin console: at the bottom of the iPad side menu, and in the iPhone's bottom bar (or under "More" when the bar is full).
- When the admin console is opened from the dashboard, or from a home-screen app, its dashboard links read "← Back to dashboard" and return in the same window.
- Admin → Navigation tabs → "Show ⚙️ Settings button" to hide the button (the admin console stays password-protected either way).

## 1.4.3 — 2026-12-09

### Fixed
- iPhone home-screen app: the tab bar icons were cut off at the bottom (caused by the 1.4.2 change, now removed).
- iPhone home-screen app: the empty band at the bottom of the screen. After the on-screen keyboard has been used, iOS can leave a home-screen web app's screen area shorter than the real screen until the app is force-quit. Prisma Sky now notices this when the keyboard closes or when you return to the app, and makes iOS measure the screen again.
- Text typed into a list's "Add" box is no longer erased if the screen refreshes before you tap Add.

## 1.4.2 — 2026-12-09

### Fixed
- iPhone: when opened from the home screen, the dashboard left an empty band at the bottom of the screen. iOS sometimes reports a home-screen app's screen as shorter than it is (by about the status bar's height). The app, its tab bar and pop-up sheets now fill the real screen.

## 1.4.1 — 2026-12-09

### Changed
- Recipe import now identifies itself honestly as Prisma Sky instead of claiming to be Safari. Some sites' protection blocks requests whose browser claim doesn't add up.

### Added
- When a recipe link can't be imported, the app and admin console show **why**: what each step got back (for example "HTTP 403 from Cloudflare") and which protection service turned the request away, if it can tell. The server log records it too.

## 1.4.0 — 2026-12-09

### Added
- **Easier recipe import, modeled on RecipeSage.** If a quick download doesn't work, Prisma Sky now opens the recipe page in a real browser (Chromium, built into the Docker image) and reads it there. This handles recipes that only appear after the page's scripts run, and sites that refuse plain downloads.
- **Reads recipes without a recipe card.** For pages with no structured recipe data, Prisma Sky finds the "Ingredients" and "Instructions/Directions/Method" sections on the page itself.
- **Paste recipe text.** Copy a recipe's text from anywhere (a website, an email, a message) and paste it. Prisma Sky picks out the title, ingredients, steps, servings, times and notes, including "For the sauce:"-style sub-sections.
- **One simple Add box** on the iPad, iPhone and admin console: paste a link, a shared message containing a link, or the recipe text. Prisma Sky works out which it is.

### Changed
- Sites that refuse apps now get a plain explanation and a suggestion to paste the text. The "Save to Prisma Sky" bookmark moved to an Advanced option.
- The Docker image is larger (it now includes Chromium). Set `BROWSER_IMPORT=0` to turn browser import off.

## 1.3.0 — 2026-12-09

### Added
- **Save recipes from your browser.** A "Save to Prisma Sky" bookmark sends the recipe page you're looking at in Safari or Chrome to Prisma Sky for review. This works with sites that refuse direct imports, because the page is read by your own browser. Set it up under Admin → Recipes → Save from your browser (draggable button for computers, copy-and-paste code for iPhone/iPad, optional iPhone Share-menu Shortcut).
- When a site refuses a direct import, the app explains why and shows how to save it from the browser instead.
- Version number shown in the admin console menu and on the setup page, and returned by `/api/health`.
- Every update now gets a version number on GitHub automatically: a `vX.Y.Z` tag, a GitHub Release with these notes, and a matching Docker image tag (e.g. `:1.3.0`).
- README screenshots and this changelog.

## 1.2.0 — 2026-12-09

### Added
- iPhone layout for the dashboard: bottom tab bar with a More menu, stacked home screen, phone views for calendar, chores, meals, lists and recipes.
- iPhone-friendly admin console: slide-out menu, card-style tables, full-screen dialogs.
- Recipes: import from recipe websites, type in recipes, photos, tags, favorites, servings scaling.
- Meal planning with recipes, "add ingredients to list", and a weekly "Shop" button.

## 1.1.1 — 2026-12-09

### Changed
- New "Sunrise Stripes" logo and home-screen icon.

## 1.1.0 — 2026-12-09

### Added
- Emoji picker with all 1,914 emoji for every icon field; hides emoji your iPad can't display.

## 1.0.2 — 2026-12-09

### Fixed
- The Add button on lists didn't work on iPad.

## 1.0.1 — 2026-12-09

### Fixed
- Taps on the iPad often needed several presses to register.

## 1.0.0 — 2026-12-09

- First release: calendar (ICS subscriptions + local events), chores and rewards, meal plan, lists, photo frame and screensaver, weather, countdowns, message board, customizable home layout, admin console, Docker image.
