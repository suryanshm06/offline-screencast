@echo off
:: Request Administrator privileges automatically if not already elevated
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator privileges...
    powershell -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo Configuring Mobile Hotspot max peers to 32 and starting hotspot...
powershell -ExecutionPolicy Bypass -Command ^
  "$regPath = 'HKLM:\SYSTEM\CurrentControlSet\Services\icssvc\Settings';" ^
  "if (-not (Test-Path $regPath)) { New-Item -Path $regPath -Force | Out-Null };" ^
  "$current = (Get-ItemProperty -Path $regPath -Name 'WifiMaxPeers' -ErrorAction SilentlyContinue).WifiMaxPeers;" ^
  "if ($current -ne 32) {" ^
  "  New-ItemProperty -Path $regPath -Name 'WifiMaxPeers' -Value 32 -PropertyType DWORD -Force | Out-Null;" ^
  "  Restart-Service -Name 'icssvc' -Force;" ^
  "  Start-Sleep -Seconds 2;" ^
  "};" ^
  "$profile = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType=WindowsRuntime]::GetConnectionProfiles() | Where-Object { $_.ProfileName -eq 'Loopback' };" ^
  "$tether = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType=WindowsRuntime]::CreateFromConnectionProfile($profile);" ^
  "$tether.StartTetheringAsync() | Out-Null"

echo Done! Hotspot is active with up to 32 connections allowed.
pause