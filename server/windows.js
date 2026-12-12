// Windows install only (PRISMA_PLATFORM=windows, set by the MSI's service config).
//
// The MSI just installs files and the service. The PC-level settings live here so
// they can be changed from the admin console without reinstalling: the port, the
// admin password and keeping the PC awake. They're kept in
// C:\ProgramData\Prisma Sky\prisma-sky.ini, which updates and uninstalls leave alone.
// This module also keeps the firewall rule and the Start menu links in step with the port.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const BASE = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Prisma Sky');
const INI = path.join(BASE, 'prisma-sky.ini');
const SYS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

function load() {
  const o = { port: 8080, password: '', keepAwake: false };
  try {
    fs.readFileSync(INI, 'utf8').split(/\r?\n/).forEach(line => {
      const m = /^\s*([A-Za-z]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m) return;
      const k = m[1].toLowerCase();
      if (k === 'port') { const p = parseInt(m[2], 10); if (p > 0 && p < 65536) o.port = p; }
      else if (k === 'adminpassword') o.password = m[2];
      else if (k === 'keepawake') o.keepAwake = m[2] === '1';
    });
  } catch (e) { /* first run: defaults */ }
  return o;
}

function save(o) {
  fs.mkdirSync(BASE, { recursive: true });
  fs.writeFileSync(INI,
    '; Prisma Sky settings. Change them in the admin console (Windows settings).\r\n' +
    'Port=' + o.port + '\r\n' +
    'AdminPassword=' + (o.password || '') + '\r\n' +
    'KeepAwake=' + (o.keepAwake ? 1 : 0) + '\r\n');
}

function run(file, args) {
  return new Promise(resolve => execFile(path.join(SYS, file), args, { windowsHide: true, timeout: 20000 }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || '') + String(stderr || '') })));
}

// Let tablets on the home network in, on whatever port Prisma Sky uses.
async function firewall(port) {
  await run('netsh.exe', ['advfirewall', 'firewall', 'delete', 'rule', 'name=Prisma Sky']);
  const r = await run('netsh.exe', ['advfirewall', 'firewall', 'add', 'rule', 'name=Prisma Sky', 'dir=in', 'action=allow', 'protocol=TCP', 'localport=' + port, 'remoteip=localsubnet', 'profile=any']);
  if (!r.ok) console.log('  ⚠  Couldn’t set the Windows firewall rule: ' + r.out.trim());
}

// The Start menu shortcuts point at these, so they follow the port.
function links(port) {
  try {
    fs.mkdirSync(BASE, { recursive: true });
    const url = p => '[InternetShortcut]\r\nURL=http://localhost:' + port + p + '\r\n';
    fs.writeFileSync(path.join(BASE, 'Prisma Sky admin.url'), url('/admin/'));
    fs.writeFileSync(path.join(BASE, 'Prisma Sky dashboard.url'), url('/'));
  } catch (e) { console.log('  ⚠  Couldn’t write the Start menu links: ' + e.message); }
}

// Plugged-in sleep: never while Prisma Sky should stay up, back to Windows' usual 30 minutes otherwise.
function keepAwake(on) {
  return run('powercfg.exe', ['/change', 'standby-timeout-ac', on ? '0' : '30']);
}

async function apply(port) { await firewall(port); links(port); }

module.exports = { load, save, apply, firewall, links, keepAwake, BASE, INI };
