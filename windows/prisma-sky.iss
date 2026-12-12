; Prisma Sky for Windows — Inno Setup script.
;
; Installs the Prisma Sky server as a Windows service, with its own copy of
; Node.js, so nothing else (no Docker) is needed. Built by
; .github/workflows/windows.yml; to build by hand, see windows/README.md.
;
;   Program files:  C:\Program Files\Prisma Sky
;   Your data:      C:\ProgramData\Prisma Sky\data   (kept when you uninstall, unless you choose otherwise)
;   Logs:           C:\ProgramData\Prisma Sky\logs
;
; Silent install (for scripts):  PrismaSkySetup.exe /VERYSILENT /SUPPRESSMSGBOXES [/PORT=8080] [/PASSWORD=secret]

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#define BuildDir "..\build"
#define ServiceId "PrismaSky"

[Setup]
AppId={{6B7C2E8A-4F1D-4C3B-9E2A-7D5F1A0C9B31}
AppName=Prisma Sky
AppVersion={#AppVersion}
AppVerName=Prisma Sky {#AppVersion}
VersionInfoVersion={#AppVersion}
AppPublisher=Averexs
AppPublisherURL=https://prisma-sky.com
AppSupportURL=https://github.com/Averexs/prisma-sky/issues
AppUpdatesURL=https://github.com/Averexs/prisma-sky/releases
DefaultDirName={autopf}\Prisma Sky
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist
OutputBaseFilename=PrismaSkySetup
SetupIconFile=prisma-sky.ico
UninstallDisplayIcon={app}\prisma-sky.ico
UninstallDisplayName=Prisma Sky
WizardStyle=modern
WizardImageFile=wizard-side.bmp
WizardSmallImageFile=wizard-small.bmp
LicenseFile=..\LICENSE
Compression=lzma2/max
SolidCompression=yes
CloseApplications=no
SetupLogging=yes

[Messages]
WelcomeLabel2=This will install the Prisma Sky server on this PC.%n%nPrisma Sky runs in the background, even when nobody is signed in. Your tablets and screens connect to it over your home network.%n%nThis PC needs to stay on for the dashboard to work.

[Tasks]
Name: "nosleep"; Description: "Keep this PC from going to sleep while it's plugged in (recommended, so the dashboard is always available)"

[InstallDelete]
; start every update with a clean copy of the app (your data lives elsewhere)
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\node"

[Files]
Source: "{#BuildDir}\node\*"; DestDir: "{app}\node"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#BuildDir}\app\*"; DestDir: "{app}\app"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#BuildDir}\PrismaSkyService.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "prisma-sky.ico"; DestDir: "{app}"; Flags: ignoreversion

[Dirs]
Name: "{commonappdata}\Prisma Sky\data"
Name: "{commonappdata}\Prisma Sky\logs"

[INI]
Filename: "{app}\Prisma Sky admin.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:{code:GetPort}/admin/"
Filename: "{app}\Prisma Sky dashboard.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:{code:GetPort}/"

[Icons]
Name: "{autoprograms}\Prisma Sky admin"; Filename: "{app}\Prisma Sky admin.url"; IconFilename: "{app}\prisma-sky.ico"
Name: "{autoprograms}\Prisma Sky dashboard"; Filename: "{app}\Prisma Sky dashboard.url"; IconFilename: "{app}\prisma-sky.ico"
Name: "{autoprograms}\Prisma Sky data folder"; Filename: "{commonappdata}\Prisma Sky"

[Run]
Filename: "{sys}\powercfg.exe"; Parameters: "/change standby-timeout-ac 0"; Flags: runhidden; Tasks: nosleep
Filename: "http://localhost:{code:GetPort}/admin/"; Description: "Open the Prisma Sky admin console"; Flags: postinstall shellexec nowait skipifsilent

[UninstallRun]
Filename: "{app}\PrismaSkyService.exe"; Parameters: "stop"; Flags: runhidden waituntilterminated; RunOnceId: "StopService"
Filename: "{app}\PrismaSkyService.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveService"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Prisma Sky"""; Flags: runhidden waituntilterminated; RunOnceId: "RemoveFirewall"

[UninstallDelete]
Type: files; Name: "{app}\PrismaSkyService.xml"
Type: files; Name: "{app}\*.url"
Type: files; Name: "{app}\PrismaSkyService.*.log"

[Code]
var
  SettingsPage: TInputQueryWizardPage;

function DataDir(): String;
begin
  Result := ExpandConstant('{commonappdata}\Prisma Sky\data');
end;

function GetPort(Param: String): String;
begin
  if SettingsPage <> nil then
    Result := Trim(SettingsPage.Values[0])
  else
    Result := GetPreviousData('Port', '8080');
  if Result = '' then Result := '8080';
end;

procedure InitializeWizard();
begin
  SettingsPage := CreateInputQueryPage(wpSelectTasks,
    'Settings', 'You can change these later by running this installer again.',
    'Prisma Sky is reached at http://<this PC>:<port>/ from your tablets. Keep 8080 unless something else on this PC already uses it.' + #13#10#13#10 +
    'An admin password protects the admin console. Without one, anyone on your home network can open it.');
  SettingsPage.Add('Port:', False);
  SettingsPage.Add('Admin password (optional):', True);
  SettingsPage.Values[0] := GetPreviousData('Port', ExpandConstant('{param:PORT|8080}'));
  SettingsPage.Values[1] := GetPreviousData('Password', ExpandConstant('{param:PASSWORD|}'));
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, 'Port', GetPort(''));
  SetPreviousData(PreviousDataKey, 'Password', SettingsPage.Values[1]);
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  P: Integer;
begin
  Result := True;
  if (SettingsPage <> nil) and (CurPageID = SettingsPage.ID) then begin
    P := StrToIntDef(Trim(SettingsPage.Values[0]), 0);
    if (P < 1) or (P > 65535) then begin
      MsgBox('Enter a port number between 1 and 65535 (8080 is a good choice).', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

function XmlEscape(S: String): String;
begin
  StringChangeEx(S, '&', '&amp;', True);
  StringChangeEx(S, '<', '&lt;', True);
  StringChangeEx(S, '>', '&gt;', True);
  StringChangeEx(S, '"', '&quot;', True);
  StringChangeEx(S, '''', '&apos;', True);
  Result := S;
end;

procedure RunHidden(const FileName, Params: String);
var
  Code: Integer;
begin
  Exec(FileName, Params, '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

// Stop the running service before files are replaced (an update).
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Svc: String;
begin
  Result := '';
  Svc := ExpandConstant('{app}\PrismaSkyService.exe');
  if FileExists(Svc) then begin
    WizardForm.PreparingLabel.Caption := 'Stopping Prisma Sky…';
    RunHidden(Svc, 'stop');
    Sleep(1500);
  end;
end;

procedure WriteServiceConfig();
var
  X, Pw: String;
begin
  Pw := SettingsPage.Values[1];
  X := '<service>' + #13#10 +
    '  <id>{#ServiceId}</id>' + #13#10 +
    '  <name>Prisma Sky</name>' + #13#10 +
    '  <description>Prisma Sky family dashboard server (http://localhost:' + GetPort('') + '/)</description>' + #13#10 +
    '  <executable>%BASE%\node\node.exe</executable>' + #13#10 +
    '  <arguments>"%BASE%\app\server\index.js"</arguments>' + #13#10 +
    '  <workingdirectory>%BASE%\app</workingdirectory>' + #13#10 +
    '  <startmode>Automatic</startmode>' + #13#10 +
    '  <onfailure action="restart" delay="10 sec"/>' + #13#10 +
    '  <onfailure action="restart" delay="30 sec"/>' + #13#10 +
    '  <resetfailure>1 hour</resetfailure>' + #13#10 +
    '  <stoptimeout>15 sec</stoptimeout>' + #13#10 +
    '  <env name="PRISMA_PLATFORM" value="windows"/>' + #13#10 +
    '  <env name="NODE_ENV" value="production"/>' + #13#10 +
    '  <env name="PORT" value="' + GetPort('') + '"/>' + #13#10 +
    '  <env name="DATA_DIR" value="' + XmlEscape(DataDir()) + '"/>' + #13#10;
  if Pw <> '' then
    X := X + '  <env name="ADMIN_PASSWORD" value="' + XmlEscape(Pw) + '"/>' + #13#10;
  X := X +
    '  <logpath>' + XmlEscape(ExpandConstant('{commonappdata}\Prisma Sky\logs')) + '</logpath>' + #13#10 +
    '  <log mode="roll-by-size"><sizeThreshold>2048</sizeThreshold><keepFiles>4</keepFiles></log>' + #13#10 +
    '</service>' + #13#10;
  SaveStringToFile(ExpandConstant('{app}\PrismaSkyService.xml'), X, False);
end;

// Wait until the server answers, so "Open the admin console" doesn't show an error page.
function WaitForServer(Seconds: Integer): Boolean;
var
  Http: Variant;
  I: Integer;
begin
  Result := False;
  for I := 1 to Seconds do begin
    try
      Http := CreateOleObject('WinHttp.WinHttpRequest.5.1');
      Http.SetTimeouts(1000, 1000, 1000, 1000);
      Http.Open('GET', 'http://localhost:' + GetPort('') + '/api/version', False);
      Http.Send('');
      if Http.Status = 200 then begin
        Result := True;
        Exit;
      end;
    except
    end;
    Sleep(1000);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Svc: String;
begin
  if CurStep = ssPostInstall then begin
    Svc := ExpandConstant('{app}\PrismaSkyService.exe');
    WizardForm.StatusLabel.Caption := 'Starting Prisma Sky…';
    WriteServiceConfig();
    RunHidden(Svc, 'install');  // already installed on an update: harmless
    // let tablets on your home network in (only devices on the same local network)
    RunHidden(ExpandConstant('{sys}\netsh.exe'), 'advfirewall firewall delete rule name="Prisma Sky"');
    RunHidden(ExpandConstant('{sys}\netsh.exe'), 'advfirewall firewall add rule name="Prisma Sky" dir=in action=allow protocol=TCP localport=' + GetPort('') + ' remoteip=localsubnet profile=any');
    RunHidden(Svc, 'start');
    if not WaitForServer(45) then
      SuppressibleMsgBox('Prisma Sky was installed, but it didn''t start.' + #13#10#13#10 +
        'Another program may already be using port ' + GetPort('') + '. Run this installer again and choose another port, or look in ' +
        ExpandConstant('{commonappdata}\Prisma Sky\logs') + ' for details.', mbError, MB_OK, IDOK);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and not UninstallSilent then begin
    if MsgBox('Also delete your Prisma Sky data?' + #13#10#13#10 +
      'This removes your calendars, chores, recipes, photos and settings in ' + ExpandConstant('{commonappdata}\Prisma Sky') + '.' + #13#10#13#10 +
      'Choose No to keep it, for example to install Prisma Sky again later.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      DelTree(ExpandConstant('{commonappdata}\Prisma Sky'), True, True, True);
  end;
end;
