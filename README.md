<p align="center"><img src="public/icons/icon-192.png" width="120" alt="Prisma Sky logo"></p>

# Prisma Sky

<p align="center">
  <a href="https://github.com/Averexs/prisma-sky/releases/latest"><img src="https://img.shields.io/github/v/release/Averexs/prisma-sky?label=version&color=5b7cfa" alt="Latest version"></a>
  <a href="https://github.com/Averexs/prisma-sky/actions/workflows/docker.yml"><img src="https://github.com/Averexs/prisma-sky/actions/workflows/docker.yml/badge.svg" alt="Docker image build"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Averexs/prisma-sky?color=58cc80" alt="MIT License"></a>
</p>

**🌈 [prisma-sky.com](https://prisma-sky.com)** — guides, screenshots and the full documentation.

A self-hosted, Skylight-style family wall calendar and dashboard. It's built to turn an **old iPad** into a full-screen family hub, and it works on your **iPhone** too. It runs in **Docker** (or with a **Windows installer**), and you set up everything from a **web admin console**.

- **Dashboard (iPad / iPhone):** `http://<server-ip>:8080/`
- **Admin console:** `http://<server-ip>:8080/admin`

<p align="center"><img src="docs/screenshots/ipad-home.png" alt="Prisma Sky home screen on an iPad: clock, weather, countdowns, upcoming events, today's chores, meals, a photo frame and the grocery list" width="900"></p>

## Screenshots

| Calendar (week) | Chore chart |
|---|---|
| <img src="docs/screenshots/ipad-calendar.png" alt="Week calendar with color-coded events per family member"> | <img src="docs/screenshots/ipad-chores.png" alt="Chore chart with a column per family member, routines and stars"> |
| **Meal plan** | **Recipes** |
| <img src="docs/screenshots/ipad-meals.png" alt="Weekly meal plan grid with recipes"> | <img src="docs/screenshots/ipad-recipe.png" alt="Recipe view with servings, ingredients and steps"> |

**Smart Home:** Home Assistant devices as tiles, with the layout read from a Lovelace dashboard.

<p align="center"><img src="docs/screenshots/ipad-smarthome.png" alt="Smart Home tab with lights, thermostat, locks, garage door and a camera from Home Assistant" width="900"></p>

**On iPhone:** the same dashboard switches to a phone layout automatically.

<p align="center"><img src="docs/screenshots/iphone.png" alt="Prisma Sky on iPhone: home, month calendar, a recipe, and the meal plan" width="900"></p>

**Admin console:** drag-and-drop home screen editor, plus settings for everything else.

<p align="center"><img src="docs/screenshots/admin-layout.png" alt="Admin console layout editor" width="900"></p>

## Features

| Skylight feature | Prisma Sky |
|---|---|
| Calendar sync (Google, iCloud, Outlook…) | ✅ Subscribe to any ICS/webcal feed, with color coding per person |
| Calendar views | ✅ Day (one column per family member), Week, Month, List; filter by person |
| Add events on the tablet | ✅ Local events with repeat (daily/weekly/biweekly/monthly/yearly), "delete this one / all" |
| Family profiles | ✅ Name, photo or emoji avatar, color, birthday (birthdays appear on the calendar automatically) |
| Chore chart & routines | ✅ Per-person columns, morning/afternoon/evening groups, daily/weekday/monthly/one-off, tap to complete with a celebration |
| Rewards / stars | ✅ Chores earn stars, kids redeem rewards, optional parent PIN |
| Meal planning | ✅ Weekly grid, custom meal slots; plan a saved recipe with one tap; "🛒 Shop" adds the whole week's ingredients to your grocery list |
| Recipes | ✅ Import from almost any recipe website by pasting a link (or type one in), import exports from RecipeSage / Tandoor (JSON-LD), photos, tags, favorites, servings scaling, step-by-step view |
| Lists | ✅ Grocery, to-do, any list; add from the tablet keyboard or the admin |
| Photo frame / screensaver | ✅ Upload photos, auto-resize for old iPads, idle slideshow with clock & weather |
| Sleep mode | ✅ Nightly dim clock, black screen or photos; auto dark theme; on a Raspberry Pi the monitor can switch fully off |
| Weather | ✅ Current + forecast via Open-Meteo (no API key) |
| — | ➕ **Smart home**: Home Assistant lights, thermostats, locks, garage doors, blinds, scenes, media, sensors and cameras in a Smart Home tab and a Home screen widget. The layout can come from a Lovelace dashboard |
| — | ➕ Countdowns, message board (with drawn notes), text widget, web embed |
| — | ➕ **Fully customizable home screen**: drag-and-drop widget layout editor, themes, fonts, text size, tab order |

Everything is stored in one JSON file (`data/db.json`) plus a photos folder. There's no database to manage.

## Quick start

The image is built automatically by GitHub Actions for `amd64`, `arm64` and `armv7` (so it runs on a Raspberry Pi as well), and published to `ghcr.io/averexs/prisma-sky`.

1. On your server, create a folder with this `docker-compose.yml`:

```yaml
services:
  prisma-sky:
    image: ghcr.io/averexs/prisma-sky:latest
    container_name: prisma-sky
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      - ADMIN_PASSWORD=change-me       # password for the admin console
      - TZ=America/New_York            # your time zone
    volumes:
      - ./data:/data
```

2. Start it:

```bash
docker compose up -d
```

3. Open `http://<server-ip>:8080/admin` to set things up, then `http://<server-ip>:8080/` on the iPad.

**Update to the latest version:** `docker compose pull && docker compose up -d`

**Pin a version** (optional): use a version tag such as `ghcr.io/averexs/prisma-sky:1.3.0` instead of `:latest`. See [Releases](https://github.com/Averexs/prisma-sky/releases) or [CHANGELOG.md](CHANGELOG.md) for what changed. The version you are running is shown at the bottom of the admin console's menu.

**Build from source instead:** clone the repo and run `docker compose -f docker-compose.build.yml up -d --build`.

Data persists in `./data` next to `docker-compose.yml`.

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `ADMIN_PASSWORD` | *(empty = no login)* | Password for `/admin`. **Set this.** |
| `TZ` | container default (UTC) | **Set to your time zone** (e.g. `America/New_York`). All-day events, chores and repeats use it. |
| `PORT` | `8080` | Port inside the container |
| `DATA_DIR` | `/data` | Where `db.json` and photos live |
| `SESSION_SECRET` | auto-generated | Signs admin login cookies |
| `BROWSER_IMPORT` | `1` | Recipe import opens pages in the built-in Chromium when needed. Set to `0` to turn this off (saves memory on very small machines). |
| `ALLOW_PRIVATE_FETCH` | `0` | Set to `1` to allow recipe import from addresses on your own network (e.g. a self-hosted Mealie/Tandoor). Off by default so the import can't be used to probe your LAN. |

### Run without Docker

```bash
npm install
ADMIN_PASSWORD=secret TZ=America/New_York npm run dev   # stores data in ./data
```

Requires Node 18+.

### Windows (no Docker)

On a Windows 10 or 11 PC that stays on, you can download **[PrismaSkySetup.exe](https://github.com/Averexs/prisma-sky/releases/latest/download/PrismaSkySetup.exe)** and run it. It installs Prisma Sky as a background service, with nothing else needed. Windows may show "Windows protected your PC" because the installer isn't code-signed yet. Click **More info → Run anyway**. See [Install on Windows](https://prisma-sky.com/start/install-windows/) and [`windows/`](windows/README.md).

## Setting up the iPad

1. Open **Safari** on the iPad and go to `http://<server-ip>:8080/`.
2. Tap **Share → Add to Home Screen**. Launch it from the icon. It runs full-screen with no browser bars (`apple-mobile-web-app-capable`).
3. **Settings → Display & Brightness → Auto-Lock → Never**, and keep it plugged in.
4. Optional: **Settings → Accessibility → Guided Access** to lock the iPad to the dashboard.
5. Give your server a fixed IP (a DHCP reservation in your router) so the home-screen icon keeps working.

**On your iPhone:** open the same address in Safari. The dashboard switches to a phone layout automatically (bottom tab bar, stacked screens, full-size text). Use Share → Add to Home Screen for an app icon. The admin console (`/admin`) also works on a phone, with a slide-out menu.

**Compatibility:** the tablet app is plain ES5 JavaScript with no build step. It avoids CSS grid, flex `gap`, `fetch` and modern APIs, so it works on **Safari for iOS 9.3+**. That covers iPad 2/3/4, iPad mini 1–4, iPad Air 1–2 and every newer model. The layout scales with screen size and works in both landscape and portrait (in portrait, widgets stack and the tab bar moves to the bottom).

> Emoji newer than your iPad's iOS version would show up as blank boxes. The emoji picker detects this automatically and only offers emoji your iPad can display.

## Connecting calendars

In **Admin → Calendars → Add calendar**, paste an ICS link and click **Test URL**:

- **Google Calendar:** Settings → *your calendar* → Integrate calendar → **Secret address in iCal format**
- **iCloud:** Calendar app → share icon next to the calendar → **Public Calendar** → copy link (`webcal://` is fine)
- **Outlook / Microsoft 365:** Settings → Calendar → Shared calendars → **Publish a calendar** → ICS link
- School, sports-team and holiday calendars usually offer an "iCal/ICS subscribe" link.

Assign each calendar to a family member to color-code it. Subscribed calendars are **read-only**. Events created on the tablet or in the admin are stored in Prisma Sky itself (Skylight's two-way Google sync needs OAuth and is not included).

## Recipes

Open the **Recipes** tab on the iPad or phone (or **Admin → Recipes**), tap **＋ Add**, and paste either:

- **A link to a recipe.** A link inside a shared message ("Check out this recipe! https://…") works too. Prisma Sky reads the recipe details most sites publish. If that doesn't work, it opens the page in a real browser built into the app (the same approach as [RecipeSage](https://github.com/julianpoy/recipesage)), lets the page finish loading, and reads the recipe there. Pages without a recipe card are read from their "Ingredients" and "Instructions" sections.
- **The recipe's text.** Copy it from a website, an email or a message and paste it. Prisma Sky picks out the title, ingredients, steps, servings, times and notes.

You always see the result before it's saved. Some sites don't allow apps to read their pages at all. For those, Prisma Sky tells you, and pasting the text works.

**Moving from another recipe app?** Export your recipes as **JSON-LD** and import the file. In RecipeSage that's **Settings → Export Recipe Data → JSON-LD**; Tandoor, and any app that writes schema.org recipe files, work too. On the iPad or phone, tap **＋ Add → 📁 Import recipes from another app**, or drop the file on **Admin → Recipes → Import from another app**. You'll see how many recipes were found and which ones you already have before anything is saved. Photos download in the background. If a photo in the file is small (RecipeSage free accounts only keep 200×200 copies), Prisma Sky fetches the full-size one from the recipe's original website. **✨ Get sharper photos** does the same for recipes you've already imported. To go the other way, **Admin → Recipes** has a link that downloads every recipe as JSON-LD (or use **⬇️ Export** on a single recipe). RecipeSage and Tandoor can import that file, and it makes a handy backup.

**Advanced:** under **Admin → Recipes** there's also a "Save to Prisma Sky" bookmark that sends the page open in your own browser. You can also simply **✍️ type a recipe in**.

From a recipe you can **📅 Plan meal** (pick a day and meal), **🛒 Add to list** (untick what you already have), favorite it, and change servings (quantities scale automatically). In **Meals**, tap any slot to pick from your recipes. **🛒 Shop** adds every ingredient for the week's planned recipes to your grocery list, skipping items already on it.

## Smart home (Home Assistant)

Prisma Sky can show and control your [Home Assistant](https://www.home-assistant.io/) devices in a **💡 Smart Home** tab and a Home screen widget. The tiles are drawn by Prisma Sky itself, so they're fast on old iPads and work on the iPhone layout too.

1. In Home Assistant, click your name (bottom of the sidebar), open **Security**, and create a **long-lived access token**.
2. In **Admin → Smart Home**, enter your Home Assistant address (for example `http://homeassistant.local:8123` or `http://192.168.1.20:8123`) and paste the token. Click **Test connection**, then **Save & connect**. The Smart Home tab switches on by itself.
3. Choose what appears:
   - **Use a Home Assistant dashboard (recommended).** In Home Assistant, make a dashboard just for Prisma Sky (**Settings → Dashboards → Add dashboard**) and pick it here. Each view becomes a tab, headings and card titles become groups, and every card's devices become tiles. Edits you make in Home Assistant show up on the tablet within seconds. Standard cards (tile, entities, glance, button, thermostat, light, media control, picture entity…) translate directly. Custom cards (Mushroom, button-card…) are shown as simple tiles for the devices they use. You can hide individual devices from the preview.
   - **Pick devices here.** Choose devices and sort them into named groups in the admin console.
4. Pick **favorites** for the Home screen widget, and add the **💡 Smart Home** widget under **Home layout**.

Like in Home Assistant, tapping a light, switch or fan tile toggles it, and tapping its **icon** opens a big dimmer you drag up and down for brightness or fan speed, plus colors for color bulbs. Tapping a scene or script runs it. Thermostats, locks, garage doors, blinds, media players, vacuums and cameras open a panel with their controls; cameras open live video.

**Security:** the token stays on the Prisma Sky server, never on the iPad. The dashboard can only see and control the devices on its Smart Home layout. With a parent PIN set (Admin → Settings), unlocking doors, opening garage doors and gates, and disarming the alarm ask for it; locking and closing never do. Use a local `http://` address if you can. Home Assistant behind HTTPS needs a certificate the Prisma Sky container trusts.

## Customizing the dashboard

- **Home layout:** drag and resize widgets on a 12×8 grid. Click a widget to set its options (for example, an agenda for just one child, a specific grocery list, or photo timing). You can change the grid size and spacing. Widgets **auto-size to their box**: make one bigger and its text and icons grow with it. You can switch this off per widget and set a fixed size instead.
- **Widgets:** Clock, Weather, Agenda, Month calendar, Chores, Today's meals, List, Countdowns, Photo frame, Message board, Star chart, Family, Text/note, Smart Home, Web embed.
- **Appearance:** theme presets, colors, light/dark/auto, font, text size, corner roundness, background photo.
- **Navigation tabs:** show, hide, reorder, rename or re-icon the Home / Calendar / Chores / Rewards / Meals / Lists / Photos tabs.
- **Tablet permissions:** choose which things can be edited on the tablet itself.
- **Emoji icon picker:** every icon field (avatars, chores, rewards, lists, countdowns, recipes, tabs) opens a searchable picker with all 1,914 standard emoji. The iPad reports which emoji it can draw, and the picker hides or dims ones it can't show (older iOS versions lack newer emoji).

Changes appear on the iPad within about 8 seconds, with no reload needed.

## Security notes

- The **dashboard and its edit endpoints are open to anyone on your network**. That's what makes a shared family tablet work. Don't expose port 8080 to the internet. For remote access, use a VPN (Tailscale/WireGuard) or a reverse proxy with authentication.
- The admin console is protected by `ADMIN_PASSWORD`, with a 30-day login cookie and login rate limiting.
- The parent PIN is a convenience lock for kids, not a security boundary.

## Backups

**Admin → Backup & restore** downloads everything as JSON. To include photos, back up the whole `./data` folder.

## Project layout

```
server/            Node.js + Express API
  index.js         routes (tablet + admin), photo upload, backups
  store.js         JSON-file storage with atomic writes
  calendar.js      ICS fetching/expansion (node-ical) + local recurring events
  weather.js       Open-Meteo client
public/tablet/     iPad dashboard (ES5, no build step)
public/admin/      admin console
public/icons/      home-screen icons
```

## Raspberry Pi touchscreen

Prisma Sky also runs on a touch monitor connected to a Raspberry Pi with [FullPageOS](https://github.com/guysoft/FullPageOS). It scales to the screen (a 1080p monitor shows the iPad layout about 1.4× larger), shows a built-in **on-screen keyboard** when you tap a text box, and can **turn the monitor off at night** and wake it with a touch.

One command on the Pi points FullPageOS at your dashboard and installs the screen-off helper ([`extras/raspberry-pi-kiosk`](extras/raspberry-pi-kiosk)):

```bash
curl -fsSL https://raw.githubusercontent.com/Averexs/prisma-sky/main/extras/raspberry-pi-kiosk/install.sh | sudo bash -s -- --url http://192.168.1.20:8080/
```

Then choose **Admin → Sleep & screensaver → While asleep show → Turn the screen off**. The on-screen keyboard can be set to Automatic, Always or Never under **Admin → Settings**. Full guide: [prisma-sky.com/guides/raspberry-pi](https://prisma-sky.com/guides/raspberry-pi/).

### Boot splash

A Prisma Sky boot screen for Raspberry Pi OS and FullPageOS is in [`extras/raspberry-pi-splash`](extras/raspberry-pi-splash). Install it with one command on the Pi:

```bash
curl -fsSL https://raw.githubusercontent.com/Averexs/prisma-sky/main/extras/raspberry-pi-splash/install.sh | sudo bash
```

## License

Prisma Sky is free and open source under the [MIT License](LICENSE).

## Credits

Emoji data from [unicode-emoji-json](https://github.com/muan/unicode-emoji-json) (MIT License, © 2019 Mu-An Chiou).
