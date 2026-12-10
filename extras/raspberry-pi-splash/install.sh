#!/bin/bash
# Prisma Sky boot splash for Raspberry Pi OS (Bookworm / Trixie) and FullPageOS.
#
#   sudo ./install.sh              install the splash (picks the size for your screen)
#   sudo ./install.sh --no-rainbow also hide the Pi's rainbow test screen at power-on
#   sudo ./install.sh --restore    put the original splash back
#
# On FullPageOS it replaces the picture FullPageOS shows while booting (shown
# with fbi from the boot partition); elsewhere it replaces the Plymouth 'pix'
# splash that Raspberry Pi OS uses.
#
# Works from a downloaded copy of this folder, or straight from GitHub:
#   curl -fsSL https://raw.githubusercontent.com/Averexs/prisma-sky/main/extras/raspberry-pi-splash/install.sh | sudo bash
set -e

RAW="https://raw.githubusercontent.com/Averexs/prisma-sky/main/extras/raspberry-pi-splash"
THEME=/usr/share/plymouth/themes/pix
SIZES="3840x2160 1920x1200 1920x1080 1280x800 1280x720 1024x600 800x480 1080x1920 720x1280"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || echo .)"

say() { printf '\033[1;35m▸\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Run this with sudo:  sudo $0 $*"

NO_RAINBOW=0; RESTORE=0
for a in "$@"; do
  case "$a" in
    --no-rainbow) NO_RAINBOW=1 ;;
    --restore) RESTORE=1 ;;
    -h|--help) sed -n '2,9p' "$0" 2>/dev/null | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Unknown option: $a" ;;
  esac
done

CONFIG=/boot/firmware/config.txt; [ -f "$CONFIG" ] || CONFIG=/boot/config.txt
BOOT=$(dirname "$CONFIG")

# FullPageOS shows its own splash with fbi (splashscreen.service) instead of Plymouth.
FPOS_SERVICE=""
for f in /etc/systemd/system/splashscreen.service /lib/systemd/system/splashscreen.service; do [ -f "$f" ] && FPOS_SERVICE=$f && break; done
if [ -n "$FPOS_SERVICE" ] || [ -f "$BOOT/fullpageos.txt" ] || [ -f /etc/fullpageos_version ]; then
  MODE=fullpageos
  # the image path is in the service, e.g. ExecStart=/usr/bin/fbi … -a /boot/firmware/splash.png
  FPOS_IMG=$( [ -n "$FPOS_SERVICE" ] && grep -o '/[^ ]*\.png' "$FPOS_SERVICE" | head -1 )
  [ -n "$FPOS_IMG" ] || FPOS_IMG="$BOOT/splash.png"
else
  MODE=plymouth
fi

rebuild() {
  say "Rebuilding the boot image (this takes a minute)…"
  if plymouth-set-default-theme --help 2>&1 | grep -q -- '--rebuild-initrd'; then
    plymouth-set-default-theme --rebuild-initrd pix >/dev/null
  else
    plymouth-set-default-theme pix && update-initramfs -u >/dev/null
  fi
}

if [ "$RESTORE" = 1 ] && [ "$MODE" = fullpageos ]; then
  [ -f "$FPOS_IMG.orig" ] || die "No saved original splash found next to $FPOS_IMG."
  cp "$FPOS_IMG.orig" "$FPOS_IMG"
  say "Original FullPageOS splash restored. Reboot to see it."
  exit 0
fi

if [ "$RESTORE" = 1 ]; then
  [ -f "$THEME/splash.png.orig" ] || die "No saved original splash found in $THEME."
  cp "$THEME/splash.png.orig" "$THEME/splash.png"
  if [ -f "$CONFIG" ] && grep -q '^disable_splash=1  # prisma-sky' "$CONFIG"; then
    sed -i '/^disable_splash=1  # prisma-sky/d' "$CONFIG"; say "Rainbow screen turned back on."
  fi
  rebuild
  say "Original Raspberry Pi splash restored. Reboot to see it."
  exit 0
fi

# 1. Make sure the graphical splash is installed and switched on.
if [ "$MODE" = fullpageos ]; then
  say "FullPageOS detected → replacing its boot picture ($FPOS_IMG)."
  if [ -n "$FPOS_SERVICE" ] && ! systemctl is-enabled --quiet splashscreen.service 2>/dev/null; then
    systemctl enable splashscreen.service >/dev/null 2>&1 && say "Turned on FullPageOS's splash screen service."
  fi
  command -v fbi >/dev/null || { say "Installing fbi (shows the splash)…"; apt-get update -qq && apt-get install -y -qq fbi >/dev/null || true; }
elif [ ! -d "$THEME" ]; then
  say "Installing the Raspberry Pi boot splash package…"
  apt-get update -qq && apt-get install -y -qq rpd-plym-splash >/dev/null || apt-get install -y -qq plymouth plymouth-themes >/dev/null
fi
if [ "$MODE" = plymouth ]; then
  [ -d "$THEME" ] || die "The Raspberry Pi splash theme isn't available on this system ($THEME is missing)."
  if command -v raspi-config >/dev/null; then
    raspi-config nonint do_boot_splash 0 || true   # 0 = enable (adds 'quiet splash' to the kernel command line)
  fi
fi

# 2. Pick the image that matches the screen.
RES=""
for f in /sys/class/drm/card*-*/modes; do
  [ -s "$f" ] && grep -q connected "$(dirname "$f")/status" 2>/dev/null && { RES=$(head -1 "$f"); break; }
done
[ -n "$RES" ] || { [ -r /sys/class/graphics/fb0/virtual_size ] && RES=$(tr ',' 'x' < /sys/class/graphics/fb0/virtual_size); } || true
RES=${RES%%[!0-9x]*}
PICK=1920x1080
if [ -n "$RES" ]; then
  W=${RES%x*}; H=${RES#*x}
  best=999999
  for s in $SIZES; do
    sw=${s%x*}; sh=${s#*x}
    if [ "$s" = "$RES" ]; then PICK=$s; best=0; break; fi
    # prefer the same shape, then the closest size not smaller than the screen
    d=$(( ( (sw * 1000 / sh) - (W * 1000 / H) ) )); d=${d#-}
    big=$(( sw >= W && sh >= H ? 0 : 500 ))
    score=$(( d * 10 + big + ( (sw - W) > 0 ? (sw - W) / 100 : (W - sw) / 50 ) ))
    [ "$score" -lt "$best" ] && { best=$score; PICK=$s; }
  done
  say "Screen is ${W}×${H} → using the ${PICK} splash."
else
  say "Couldn't detect the screen size → using the 1920×1080 splash."
fi

TMP=$(mktemp)
if [ -f "$HERE/splash-$PICK.png" ]; then cp "$HERE/splash-$PICK.png" "$TMP"
else
  say "Downloading splash-$PICK.png…"
  curl -fsSL "$RAW/splash-$PICK.png" -o "$TMP" || die "Download failed. Check the Pi's internet connection."
fi

# 3. Install it (keeping the original so --restore can put it back).
if [ "$MODE" = fullpageos ]; then
  mkdir -p "$(dirname "$FPOS_IMG")"
  [ -f "$FPOS_IMG.orig" ] || cp "$FPOS_IMG" "$FPOS_IMG.orig" 2>/dev/null || true
  install -m 644 "$TMP" "$FPOS_IMG"; rm -f "$TMP"
  if [ "$NO_RAINBOW" = 1 ] && [ -f "$CONFIG" ] && ! grep -q '^disable_splash=1' "$CONFIG"; then
    echo 'disable_splash=1  # prisma-sky' >> "$CONFIG"; say "Rainbow power-on screen hidden."
  fi
  say "Done! Reboot to see the Prisma Sky splash:  sudo reboot"
  exit 0
fi
[ -f "$THEME/splash.png.orig" ] || cp "$THEME/splash.png" "$THEME/splash.png.orig" 2>/dev/null || true
install -m 644 "$TMP" "$THEME/splash.png"; rm -f "$TMP"

if [ "$NO_RAINBOW" = 1 ] && [ -f "$CONFIG" ] && ! grep -q '^disable_splash=1' "$CONFIG"; then
  echo 'disable_splash=1  # prisma-sky' >> "$CONFIG"; say "Rainbow power-on screen hidden."
fi

rebuild
say "Done! Reboot to see the Prisma Sky splash:  sudo reboot"
