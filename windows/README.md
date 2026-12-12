# Prisma Sky for Windows

`PrismaSkySetup.exe` installs the Prisma Sky server on a Windows 10 or 11 PC, with no Docker needed.

## What it does

- Installs the app to `C:\Program Files\Prisma Sky`. It comes with its own copy of Node.js, so nothing else needs to be installed.
- Runs Prisma Sky as a Windows service called **Prisma Sky** (using [WinSW](https://github.com/winsw/winsw)). The service:
  - starts with the PC, even before anyone signs in;
  - restarts itself if it crashes.
- Keeps your data in `C:\ProgramData\Prisma Sky\data` and logs in `C:\ProgramData\Prisma Sky\logs`.
- Adds a firewall rule called **Prisma Sky**, so tablets on your home network can connect. It only lets in devices on the same local network.
- Adds Start menu shortcuts for the admin console, the dashboard and the data folder.
- Can optionally stop the PC from sleeping while it's plugged in.

**Updating:** run the newer `PrismaSkySetup.exe`. Your settings and data are kept. When a newer version is out, the admin console shows an **Update** button with a link to the download.

**Changing the port or admin password:** run the installer again.

**Uninstalling:** use **Settings → Apps → Prisma Sky → Uninstall**. It asks whether to delete your data as well. If you keep it, a later install picks it up again.

**Moving between Windows and Docker:** use **Admin → Backup** to download a backup on one, then restore it on the other.

## Building

The installer is built by [`.github/workflows/windows.yml`](../.github/workflows/windows.yml) on every push to `main`. The same workflow:

- installs it on a Windows machine;
- checks the service starts, survives an update and uninstalls cleanly;
- attaches it to the version's GitHub Release as `PrismaSkySetup.exe`.

To build it by hand on Windows, you need Node.js 22 and [Inno Setup 6](https://jrsoftware.org/isdl.php). Run:

```powershell
powershell -ExecutionPolicy Bypass -File windows\build.ps1
```

## Removing Windows support

Everything for Windows is kept separate, so the project can go back to Docker only. Delete these:

- `windows/` (this folder)
- `.github/workflows/windows.yml`
- `website/src/content/docs/start/install-windows.mdx`, and its sidebar entry in `website/astro.config.mjs`

The server's Windows code only runs when `PRISMA_PLATFORM=windows`, which only the installer sets. That covers:

- the `PLATFORM` / `PRISMA_PLATFORM` lines and `/api/admin/about` in `server/index.js`;
- the Windows browser paths in `server/browser.js`;
- `winInfo` in `public/admin/admin.js`.

You can remove those too, or leave them, since they do nothing in Docker.
