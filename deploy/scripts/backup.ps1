param(
  [string]$BackupDir = ".\backups",
  [string]$Passphrase = $(if ($env:BACKUP_PASSPHRASE) { $env:BACKUP_PASSPHRASE } else { "CHANGE_ME_BACKUP_PASSPHRASE_ONLY" })
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$zipPath = Join-Path $BackupDir "fincore-backup-$stamp.zip"
$encPath = "$zipPath.aes"

$sources = @()
if (Test-Path ".\data\fincore-pgdata") { $sources += ".\data\fincore-pgdata" }
$sources += ".\services\api\src\db\migrations"

Compress-Archive -Path $sources -DestinationPath $zipPath -Force

# AES-256-CBC encrypted archive using .NET Aes
$sha = [System.Security.Cryptography.SHA256]::Create()
$key = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($Passphrase))
$aes = [System.Security.Cryptography.Aes]::Create()
$aes.Key = $key
$aes.GenerateIV()
$rawBytes = [System.IO.File]::ReadAllBytes($zipPath)
$encryptor = $aes.CreateEncryptor()
$cipher = $encryptor.TransformFinalBlock($rawBytes, 0, $rawBytes.Length)
$outBytes = New-Object byte[] ($aes.IV.Length + $cipher.Length)
[Buffer]::BlockCopy($aes.IV, 0, $outBytes, 0, $aes.IV.Length)
[Buffer]::BlockCopy($cipher, 0, $outBytes, $aes.IV.Length, $cipher.Length)
[System.IO.File]::WriteAllBytes($encPath, $outBytes)
Remove-Item $zipPath -Force

$hash = (Get-FileHash $encPath -Algorithm SHA256).Hash
Set-Content -Path "$encPath.sha256" -Value "$hash  $encPath"
Write-Output "Encrypted FinCore backup created: $encPath (SHA256=$hash)"
