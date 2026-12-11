param(
    [Parameter(Mandatory=$true)][string]$BackupFile,
    [string]$HostName = "127.0.0.1",
    [int]$Port = 55432,
    [string]$Username = "finora",
    [string]$Password = $(if ($env:POSTGRES_PASSWORD) { $env:POSTGRES_PASSWORD } else { "finora-local" }),
    [string]$SourceDatabase = "finora",
    [string]$RestoreDatabase = "finora_restore"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $BackupFile)) { throw "Backup file not found: $BackupFile" }
if ($RestoreDatabase -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { throw "Invalid restore database name." }

$pgRestore = "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe"
$psql = "C:\Program Files\PostgreSQL\16\bin\psql.exe"
if (-not (Test-Path $pgRestore)) { $pgRestore = (Get-Command pg_restore.exe -ErrorAction SilentlyContinue).Source }
if (-not (Test-Path $psql)) { $psql = (Get-Command psql.exe -ErrorAction SilentlyContinue).Source }
if (-not $pgRestore -or -not $psql) { throw "pg_restore or psql not found." }

$env:PGPASSWORD = $Password
$common = "--host=$HostName", "--port=$Port", "--username=$Username"
& $psql @common "--dbname=postgres" "--set=ON_ERROR_STOP=1" "--command=DROP DATABASE IF EXISTS $RestoreDatabase"
& $psql @common "--dbname=postgres" "--set=ON_ERROR_STOP=1" "--command=CREATE DATABASE $RestoreDatabase"
& $pgRestore @common "--dbname=$RestoreDatabase" "--no-owner" "--exit-on-error" (Resolve-Path $BackupFile)
if ($LASTEXITCODE -ne 0) { throw "Backup restore failed." }

$balanceSql = @'
SELECT md5(COALESCE(string_agg(id::text || '|' || balance::text, chr(10) ORDER BY id), ''))
FROM account_balance;
'@
$historySql = @'
SELECT md5(COALESCE(string_agg(id::text || '|' || account_id::text || '|' || coalesce(category_id::text,'') || '|' || type || '|' || amount::text || '|' || transaction_date::text || '|' || coalesce(note,''), chr(10) ORDER BY id), ''))
FROM ledger_entry;
'@

function Get-Checksum([string]$DatabaseName, [string]$Sql) {
    $value = & $psql @common "--dbname=$DatabaseName" "--tuples-only" "--no-align" "--set=ON_ERROR_STOP=1" "--command=$Sql"
    if ($LASTEXITCODE -ne 0) { throw "Could not read checksum from $DatabaseName." }
    return ($value | Select-Object -First 1).Trim()
}

$sourceBalances = Get-Checksum $SourceDatabase $balanceSql
$restoreBalances = Get-Checksum $RestoreDatabase $balanceSql
$sourceHistory = Get-Checksum $SourceDatabase $historySql
$restoreHistory = Get-Checksum $RestoreDatabase $historySql

if ($sourceBalances -ne $restoreBalances) { throw "Balances differ between source and restored databases." }
if ($sourceHistory -ne $restoreHistory) { throw "History differs between source and restored databases." }

Write-Output "Backup verification passed: balances and history match."
