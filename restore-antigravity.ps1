param(
    [switch]$ForceRestart,
    [switch]$Force,
    [switch]$RemovePlugin,
    [string]$BackupFile,
    [string]$AntigravityDir = "$env:LOCALAPPDATA\Programs\Antigravity"
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Patcher = Join-Path $RootDir "scripts\patch-asar.cjs"
$BackupDir = Join-Path $RootDir "backups"
$LatestMarker = Join-Path $BackupDir "latest-original.txt"
$PluginTarget = Join-Path $env:USERPROFILE ".gemini\config\plugins\eau-rouge-mist"
$AsarPath = Join-Path $AntigravityDir "resources\app.asar"
$ExePath = Join-Path $AntigravityDir "Antigravity.exe"

Write-Host "=== Spa Night Glass :: Restore Original Antigravity ===" -ForegroundColor Cyan

if (-not $BackupFile) {
    if (-not (Test-Path -LiteralPath $LatestMarker)) {
        throw "No backup marker found at $LatestMarker. Pass -BackupFile explicitly."
    }
    $markerVal = (Get-Content -LiteralPath $LatestMarker -Raw).Trim()
    if ([System.IO.Path]::IsPathRooted($markerVal)) {
        $BackupFile = if (Test-Path -LiteralPath $markerVal) { $markerVal } else { Join-Path $BackupDir (Split-Path -Leaf $markerVal) }
    } else {
        $BackupFile = Join-Path $BackupDir $markerVal
    }
}

if (-not (Test-Path -LiteralPath $BackupFile)) {
    throw "Backup file not found: $BackupFile"
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ((Test-Path -LiteralPath $Patcher) -and $nodeCmd) {
    Write-Host "Verifying backup archive..."
    $verifyOut = & node $Patcher --verify $BackupFile
    if ($LASTEXITCODE -ne 0) {
        throw "Backup verification failed; refusing to restore corrupt archive."
    }
    Write-Host $verifyOut

    # Version mismatch guard against accidental downgrade after Antigravity auto-update
    if (Test-Path -LiteralPath $AsarPath) {
        $curInfo = (& node $Patcher --check $AsarPath) | ConvertFrom-Json
        $bakInfo = (& node $Patcher --check $BackupFile) | ConvertFrom-Json
        if ($curInfo.version -and $bakInfo.version -and ($curInfo.version -ne $bakInfo.version) -and -not $Force) {
            Write-Host ""
            Write-Host ("VERSION MISMATCH: Installed Antigravity is v{0}, but backup is v{1}." -f $curInfo.version, $bakInfo.version) -ForegroundColor Red
            Write-Host "Restoring an older backup would downgrade app.asar. Re-run with -Force if you are sure." -ForegroundColor Yellow
            exit 3
        }
    }
}

$relaunchAfter = $false
$procs = Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue
if ($procs) {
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

Copy-Item -LiteralPath $BackupFile -Destination $AsarPath -Force
Write-Host "Restored original Antigravity app.asar from: $BackupFile" -ForegroundColor Green

if ($RemovePlugin -and (Test-Path -LiteralPath $PluginTarget)) {
    Remove-Item -LiteralPath $PluginTarget -Recurse -Force
    Write-Host "Removed companion plugin from: $PluginTarget" -ForegroundColor Green
}

if ($relaunchAfter -and (Test-Path -LiteralPath $ExePath)) {
    Write-Host "Relaunching Antigravity..." -ForegroundColor Cyan
    Start-Process -FilePath $ExePath
} else {
    Write-Host "You can now launch Antigravity in clean stock state." -ForegroundColor Cyan
}
