# Prisma Sky for Windows

`PrismaSkySetup.msi` installs the Prisma Sky server on a Windows 10 or 11 PC, with no Docker needed.

## What it does

- Installs the app to `C:\Program Files\Prisma Sky`. It comes with its own copy of Node.js, so nothing else needs to be installed.
- Runs Prisma Sky as a Windows service called **Prisma Sky** (using [WinSW](https://github.com/winsw/winsw)). The service:
  - starts with the PC, even before anyone signs in;
  - restarts itself if it stops unexpectedly.
- Keeps your data in `C:\ProgramData\Prisma Sky`. Updates and uninstalls never remove it.
- Adds Start menu shortcuts for the admin console, the dashboard and the data folder.

The PC settings are changed in the admin console, under **🪟 Windows settings**, and take effect straight away:

- the **admin password**;
- **keeping the PC awake** while it's plugged in;
- the **port**.

They're saved in `C:\ProgramData\Prisma Sky\prisma-sky.ini`. The server also keeps two things matched to the port: the firewall rule (called **Prisma Sky**, and only open to devices on the same local network) and the Start menu links. If port 8080 is already taken, for example by Docker on the same PC, Prisma Sky uses the next free port and remembers it.

**Updating:** run the newer `PrismaSkySetup.msi`. Your data and settings are kept. When a newer version is out, the admin console shows an **Update** button with a link to the download.

**Uninstalling:** use **Settings → Apps → Prisma Sky → Uninstall**. This removes the service, the firewall rule and the shortcuts. Your data in `C:\ProgramData\Prisma Sky` stays, so installing again picks it up. Delete that folder yourself to remove everything.

**Moving between Windows and Docker:** use **Admin → Backup** to download a backup on one, then restore it on the other.

**Silent install (for scripts):** `msiexec /i PrismaSkySetup.msi /qn`

## Building

The MSI is built with the [WiX Toolset](https://wixtoolset.org) 5 by [`.github/workflows/windows.yml`](../.github/workflows/windows.yml). The same workflow installs it on a Windows machine and checks:

- the service starts, and photos work;
- the Windows settings work;
- a newer version updates cleanly and keeps data and settings;
- uninstalling cleans up and keeps the data.

On `main` it's attached to the version's GitHub Release. On the `windows-installer` branch it's published as the **windows-preview** pre-release.

To build by hand on Windows, you need Node.js 22 and the .NET 8 SDK. Run:

```powershell
powershell -ExecutionPolicy Bypass -File windows\build.ps1
```

## Removing Windows support

Everything for Windows is kept separate, so the project can go back to Docker only. Delete these:

- `windows/` (this folder) and `server/windows.js`
- `.github/workflows/windows.yml`
- `website/src/content/docs/start/install-windows.mdx`, and its sidebar entry in `website/astro.config.mjs`
- the **windows-preview** pre-release and the `.msi` files attached to releases

The rest only runs when `PRISMA_PLATFORM=windows`, which only the Windows service sets. That covers:

- the `win` / `PLATFORM` lines and the `/api/admin/windows` and `/api/admin/about` routes in `server/index.js`;
- the Windows browser paths in `server/browser.js`;
- `winInfo` and `SECTIONS.windows` in `public/admin/admin.js`.

You can remove those too, or leave them, since they do nothing in Docker.
