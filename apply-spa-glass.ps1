param(
    [switch]$ForceRestart,
    [switch]$DryRun,
    [switch]$SkipPlugin,
    [string]$AntigravityDir = "$env:LOCALAPPDATA\Programs\Antigravity"
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Patcher = Join-Path $RootDir "scripts\patch-asar.cjs"
$BackupDir = Join-Path $RootDir "backups"
$LatestMarker = Join-Path $BackupDir "latest-original.txt"
$BundledPlugin = Join-Path $RootDir "plugin\eau-rouge-mist"
$PluginTarget = Join-Path $env:USERPROFILE ".gemini\config\plugins\eau-rouge-mist"
$AsarPath = Join-Path $AntigravityDir "resources\app.asar"
$ExePath = Join-Path $AntigravityDir "Antigravity.exe"
$BundleCss = Join-Path $RootDir "bundle\spa-glass.css"
$BundleJs = Join-Path $RootDir "bundle\spa-glass.js"

Write-Host "=== Spa Night Glass :: Apply ===" -ForegroundColor Cyan

if (-not (Test-Path -LiteralPath $AsarPath)) {
    throw "Antigravity app.asar not found at: $AsarPath"
}
if (-not (Test-Path -LiteralPath $Patcher)) {
    throw "Patcher script not found at: $Patcher"
}
if (-not (Test-Path -LiteralPath $BundleCss) -or -not (Test-Path -LiteralPath $BundleJs)) {
    throw "Bundle files missing in: $(Join-Path $RootDir 'bundle')"
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    throw "Node.js is required on PATH to patch app.asar."
}

if (-not (Test-Path -LiteralPath $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
}

# Install or update lightweight companion theme + telemetry hook plugin
if (-not $SkipPlugin -and -not $DryRun -and (Test-Path -LiteralPath $BundledPlugin)) {
    $wasInstalled = Test-Path -LiteralPath $PluginTarget
    if (-not $wasInstalled) {
        New-Item -ItemType Directory -Path $PluginTarget -Force | Out-Null
    }
    Copy-Item -Path (Join-Path $BundledPlugin "*") -Destination $PluginTarget -Recurse -Force
    if ($wasInstalled) {
        Write-Host "Updated companion theme & telemetry plugin at: $PluginTarget" -ForegroundColor Green
    } else {
        Write-Host "Installed companion theme & telemetry plugin to: $PluginTarget" -ForegroundColor Green
    }
}

# Check current patch status
$checkOut = & node $Patcher --check $AsarPath
if ($LASTEXITCODE -ne 0) {
    throw "Failed to inspect app.asar"
}
$checkInfo = $checkOut | ConvertFrom-Json
Write-Host ("Detected Antigravity v{0} (already patched: {1})" -f $checkInfo.version, $checkInfo.patched)

$relaunchAfter = $false
$procs = Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue
if ($procs -and -not $DryRun) {
    if (-not $ForceRestart) {
        Write-Host ""
        Write-Host "Antigravity is currently running and locks resources\app.asar." -ForegroundColor Yellow
        Write-Host "Close Antigravity first, then re-run this script (or pass -ForceRestart)." -ForegroundColor Yellow
        exit 2
    }
    Write-Host "Stopping running Antigravity processes..." -ForegroundColor Yellow
    $relaunchAfter = $true
    $procs | Stop-Process -Force -ErrorAction SilentlyContinue
    $waited = 0
    while ($waited -lt 10) {
        Start-Sleep -Milliseconds 500
        $waited += 0.5
        $still = Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue
        if (-not $still) { break }
    }
    Start-Sleep -Milliseconds 600
}

# Create pristine backup ONLY when app.asar is unpatched (fresh install or after an update)
if (-not $checkInfo.patched) {
    $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $safeVer = ($checkInfo.version -replace "[^0-9A-Za-z._-]", "_")
    $backupName = "app.asar.{0}.{1}.bak" -f $safeVer, $stamp
    $backupFile = Join-Path $BackupDir $backupName
    if ($DryRun) {
        Write-Host "[DryRun] Would create pristine backup: $backupFile" -ForegroundColor DarkGray
    } else {
        Copy-Item -LiteralPath $AsarPath -Destination $backupFile -Force
        Set-Content -LiteralPath $LatestMarker -Value $backupName -Encoding UTF8
        Write-Host "Created pristine backup: $backupFile" -ForegroundColor Green
    }
} else {
    Write-Host "app.asar is already patched; refreshing Spa Night Glass hook idempotently." -ForegroundColor DarkCyan
    if (Test-Path -LiteralPath $LatestMarker) {
        $existingRef = (Get-Content -LiteralPath $LatestMarker -Raw).Trim()
        $existingBackup = if ([System.IO.Path]::IsPathRooted($existingRef)) { $existingRef } else { Join-Path $BackupDir $existingRef }
        Write-Host "Pristine rollback backup kept at: $existingBackup" -ForegroundColor DarkGray
    }
}

$tmpOut = if ($DryRun) { Join-Path $BackupDir "dryrun.app.asar.spa-tmp" } else { "$AsarPath.spa-tmp" }
try {
    if (Test-Path -LiteralPath $tmpOut) {
        Remove-Item -LiteralPath $tmpOut -Force
    }

    Write-Host "Patching ASAR with portable root: $RootDir"
    $patchOut = & node $Patcher --patch $AsarPath $tmpOut --root $RootDir
    if ($LASTEXITCODE -ne 0) {
        throw "ASAR patch failed."
    }
    Write-Host $patchOut

    Write-Host "Verifying patched ASAR integrity and JS syntax..."
    $verifyOut = & node $Patcher --verify $tmpOut
    if ($LASTEXITCODE -ne 0) {
        throw "ASAR verification failed."
    }
    Write-Host $verifyOut

    if ($DryRun) {
        Write-Host "[DryRun] Success. No files in $AntigravityDir were modified." -ForegroundColor Green
        exit 0
    }

    Move-Item -LiteralPath $tmpOut -Destination $AsarPath -Force
    Write-Host "Spa Night Glass hook applied successfully to: $AsarPath" -ForegroundColor Green
} finally {
    if (Test-Path -LiteralPath $tmpOut) {
        Remove-Item -LiteralPath $tmpOut -Force -ErrorAction SilentlyContinue
    }
}

if ($relaunchAfter -and (Test-Path -LiteralPath $ExePath)) {
    Write-Host "Relaunching Antigravity..." -ForegroundColor Cyan
    Start-Process -FilePath $ExePath
} else {
    Write-Host "Launch Antigravity to enter Spa Night Glass." -ForegroundColor Cyan
}
