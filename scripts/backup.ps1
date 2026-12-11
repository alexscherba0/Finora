param(
    [string]$HostName = "127.0.0.1",
    [int]$Port = 55432,
    [string]$Database = "finora",
    [string]$Username = "finora",
    [string]$Password = $(if ($env:POSTGRES_PASSWORD) { $env:POSTGRES_PASSWORD } else { "finora-local" }),
    [string]$OutputDirectory = ".\backups"
)

$ErrorActionPreference = "Stop"
$pgDump = "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe"
if (-not (Test-Path $pgDump)) {
    $pgDump = (Get-Command pg_dump.exe -ErrorAction SilentlyContinue).Source
}
if (-not $pgDump) { throw "pg_dump не найден. Установите PostgreSQL 16 или добавьте bin каталога в PATH." }

New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$archive = Join-Path $OutputDirectory "finora-$stamp.dump"
$env:PGPASSWORD = $Password
& $pgDump "--host=$HostName" "--port=$Port" "--username=$Username" "--dbname=$Database" "--format=custom" "--file=$archive"
if ($LASTEXITCODE -ne 0) { throw "pg_dump завершился с ошибкой." }

Write-Output $archive
