# Prisma Sky on a Raspberry Pi touchscreen

Run the dashboard on a touch monitor connected to a Raspberry Pi with [FullPageOS](https://github.com/guysoft/FullPageOS), the Pi system that boots straight into a full-screen web page.

The full guide is at **[prisma-sky.com/guides/raspberry-pi](https://prisma-sky.com/guides/raspberry-pi/)**.

## One-command setup

On the Pi, replacing the address with your Prisma Sky server's:

```bash
curl -fsSL https://raw.githubusercontent.com/Averexs/prisma-sky/main/extras/raspberry-pi-kiosk/install.sh | sudo bash -s -- --url http://192.168.1.20:8080/
```

Then `sudo reboot`. The script:

- sets the page FullPageOS opens (and keeps the old address in `fullpageos.txt.orig`);
- installs the **display helper**, which turns the monitor off at night when Prisma Sky's sleep mode is set to **Turn the screen off** (Admin → Sleep & screensaver). A touch wakes it, and it goes back off after a few minutes without a touch. It also stops the screen from blanking during the day.
- hides the **mouse pointer**: a touch monitor often also shows up as a mouse. It installs `unclutter` if needed. Run with `--show-cursor` to keep the pointer.

To remove the helper: `sudo bash -s -- --uninstall` instead of `--url …`.

## Files

| File | What it is |
|---|---|
| `install.sh` | The setup script above |
| `prisma-sky-display` | The display helper (installed to `/usr/local/bin`, runs as a systemd service). It reads `/etc/default/prisma-sky-display`. |

The helper needs X11, which FullPageOS uses. To see what it's doing: `journalctl -u prisma-sky-display -f`.
