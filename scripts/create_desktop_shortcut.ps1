# Creates a standalone Windows Desktop shortcut ("KaşifHarita.lnk") with the branded app icon.
# Portable: resolves paths dynamically from this script's repository location (zero hardcoded user paths).

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$pythonw = Join-Path $repoRoot "backend\.venv\Scripts\pythonw.exe"
$launcher = Join-Path $repoRoot "launcher\kasifharita_desktop.py"
$iconPath = Join-Path $repoRoot "launcher\kasifharita.ico"

if (-not (Test-Path $pythonw)) {
    throw "Python sanal ortamı bulunamadı: $pythonw"
}
if (-not (Test-Path $launcher)) {
    throw "Başlatıcı dosyası bulunamadı: $launcher"
}

$desktopDir = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktopDir "KaşifHarita.lnk"

$wsh = New-Object -ComObject WScript.Shell
$shortcut = $wsh.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $pythonw
$shortcut.Arguments = "`"$launcher`""
$shortcut.WorkingDirectory = $repoRoot
$shortcut.Description = "KaşifHarita — Türkiye 81 İl Keşif ve Coğrafya Uygulaması"
if (Test-Path $iconPath) {
    $shortcut.IconLocation = "$iconPath,0"
}
$shortcut.WindowStyle = 1
$shortcut.Save()

Write-Host "Masaüstü uygulama kısayolu oluşturuldu: $shortcutPath"
