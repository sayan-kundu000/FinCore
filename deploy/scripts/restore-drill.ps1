param(
  [string]$EncryptedBackupPath = "",
  [string]$Passphrase = $(if ($env:BACKUP_PASSPHRASE) { $env:BACKUP_PASSPHRASE } else { "CHANGE_ME_BACKUP_PASSPHRASE_ONLY" })
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
if (-not $EncryptedBackupPath) {
  $latest = Get-ChildItem ".\backups\*.aes" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $latest) { throw "No encrypted backup (.aes) found in .\backups" }
  $EncryptedBackupPath = $latest.FullName
}

$drillDir = ".\backups\restore-drill-verify"
if (Test-Path $drillDir) { Remove-Item $drillDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $drillDir | Out-Null

$expectedHash = (Get-Content "$EncryptedBackupPath.sha256").Split(" ")[0]
$actualHash = (Get-FileHash $EncryptedBackupPath -Algorithm SHA256).Hash
if ($expectedHash -ne $actualHash) { throw "Backup integrity checksum mismatch!" }

$allBytes = [System.IO.File]::ReadAllBytes($EncryptedBackupPath)
$iv = $allBytes[0..15]
$cipher = $allBytes[16..($allBytes.Length - 1)]
$sha = [System.Security.Cryptography.SHA256]::Create()
$key = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($Passphrase))
$aes = [System.Security.Cryptography.Aes]::Create()
$aes.Key = $key
$aes.IV = $iv
$plain = $aes.CreateDecryptor().TransformFinalBlock($cipher, 0, $cipher.Length)

$tmpZip = Join-Path $drillDir "restored.zip"
[System.IO.File]::WriteAllBytes($tmpZip, $plain)
Expand-Archive -Path $tmpZip -DestinationPath $drillDir -Force
Remove-Item $tmpZip -Force

$hasMigrations = Test-Path (Join-Path $drillDir "migrations\001_init.sql")
Write-Output "Restore drill SUCCEEDED: checksum verified, AES decrypted, migrations intact=$hasMigrations"
Remove-Item $drillDir -Recurse -Force
