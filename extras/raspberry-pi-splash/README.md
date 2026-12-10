# Prisma Sky boot splash for Raspberry Pi

A Prisma Sky boot screen for a Raspberry Pi running the dashboard (or anything else). It works on **Raspberry Pi OS** (Bookworm and Trixie, desktop or Lite) and on **FullPageOS**, and replaces the logo shown while the Pi starts up.

![Prisma Sky splash](splash-1920x1080.png)

## Install

On the Pi, run:

```bash
curl -fsSL https://raw.githubusercontent.com/Averexs/prisma-sky/main/extras/raspberry-pi-splash/install.sh | sudo bash
```

Then `sudo reboot`.

The script works out which system it's on:
- **FullPageOS:** it replaces the boot picture FullPageOS shows with its splash screen service. That's `splash.png` on the boot partition (`/boot/firmware/` on current versions, `/boot/` on older ones). No other changes are needed.
- **Raspberry Pi OS:** it replaces the Plymouth splash and turns the graphical boot splash on if it's off (Lite included).

On both, it:
- detects your screen and picks the matching image;
- keeps a copy of the original splash (and, on Raspberry Pi OS, rebuilds the boot image).

**Also hide the rainbow square** that appears for a moment at power-on:

```bash
curl -fsSL https://raw.githubusercontent.com/Averexs/prisma-sky/main/extras/raspberry-pi-splash/install.sh | sudo bash -s -- --no-rainbow
```

**Undo** (put the original splash back):

```bash
curl -fsSL https://raw.githubusercontent.com/Averexs/prisma-sky/main/extras/raspberry-pi-splash/install.sh | sudo bash -s -- --restore
```

## Images

| File | Screens |
|---|---|
| `splash-1920x1080.png` | 1080p TVs and monitors (default) |
| `splash-3840x2160.png` | 4K displays |
| `splash-1280x720.png` | 720p screens |
| `splash-1920x1200.png` | 16:10 monitors |
| `splash-1280x800.png` | 10" 1280×800 touchscreens |
| `splash-1024x600.png` | 7" 1024×600 touchscreens |
| `splash-800x480.png` | Original official 7" Raspberry Pi Touch Display |
| `splash-720x1280.png` | Raspberry Pi Touch Display 2 (7", portrait) |
| `splash-1080x1920.png` | Portrait 1080p screens |

To install one by hand:
- **FullPageOS:** copy it over `/boot/firmware/splash.png` (or `/boot/splash.png` on older versions) and reboot. You can also do this from another computer: put the SD card in, open the boot partition and replace `splash.png`.
- **Raspberry Pi OS:** copy it over `/usr/share/plymouth/themes/pix/splash.png`, run `sudo plymouth-set-default-theme --rebuild-initrd pix`, and reboot.
