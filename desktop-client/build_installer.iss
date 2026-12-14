; ============================================================================
; Smart Eye-Strain Guard - Inno Setup Installer Script
; Menghasilkan installer resmi Windows (.exe), shortcut Start Menu, Desktop,
; serta opsi opsional "Jalankan otomatis saat Windows menyala (Startup)".
;
; PRASYARAT SEBELUM COMPILE .ISS:
;   Jalankan PyInstaller terlebih dahulu di folder desktop-client/:
;   pyinstaller --noconsole --onefile --name "SmartEyeStrainGuard" ^
;     --hidden-import="pystray._win32" client_app.py
; ============================================================================

#define MyAppName "Smart Eye-Strain Guard"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "Smart Eye-Strain Guard IoT"
#define MyAppExeName "SmartEyeStrainGuard.exe"

[Setup]
AppId={{8F2A91B4-4E12-4C7D-9A15-61E93C440F10}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
OutputDir=installer_output
OutputBaseFilename=SmartEyeStrainGuard_Setup_v{#MyAppVersion}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "indonesian"; MessagesFile: "compiler:Languages\Indonesian.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Buat ikon pintasan di Desktop"; GroupDescription: "Pintasan Tambahan:"
Name: "startupicon"; Description: "Jalankan otomatis saat Windows menyala (System Tray Startup)"; GroupDescription: "Opsi Sistem:"

[Files]
Source: "dist\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
; Shortcut resmi di Start Menu Windows
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\Hapus {#MyAppName}"; Filename: "{uninstallexe}"
; Shortcut opsional di Desktop
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Registry]
; Menjalankan aplikasi dalam mode tersembunyi ke System Tray saat Windows boot (jika dicentang)
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "SmartEyeStrainGuard"; ValueData: """{app}\{#MyAppExeName}"" --minimized"; Flags: uninsdeletevalue; Tasks: startupicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Jalankan {#MyAppName} sekarang"; Flags: nowait postinstall skipifsilent
