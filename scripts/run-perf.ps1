# Запуск одного k6-тесту з моніторингом ресурсів: очищає таблиці, пише sysmon, зберігає вивід у reports/.
# Приклад: powershell -File scripts/run-perf.ps1 -Test stress -K6Args '-e THINK_SCALE=0.2'
param(
  [Parameter(Mandatory = $true)][string]$Test,          # load | stress | spike | endurance
  [string]$K6Args = '',                                 # додаткові аргументи k6 одним рядком, напр. '-e THINK_SCALE=0.2'
  [string]$K6 = $(if ($env:K6) { $env:K6 } else { 'k6' }),
  [string]$Psql = $(if ($env:PSQL) { $env:PSQL } else { 'psql' }),
  [string]$DbUrl = 'postgres://traveler:traveler@127.0.0.1:5432/traveler',
  [switch]$KeepData
)
$root = Split-Path -Parent $PSScriptRoot
$perf = Join-Path $root 'tests\performance-tests'
# Не даємо системі заснути на час тесту (запит діє, поки живе цей процес; налаштування живлення не змінюються).
# Без цього перший stress-тест був зірваний 13-хвилинним сном S3 (див. журнал Kernel-Power).
Add-Type -Namespace Win -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[void][Win.Power]::SetThreadExecutionState([uint32]2147483649)  # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
Set-Location $perf
if (-not $KeepData) { & $Psql $DbUrl -q -c 'TRUNCATE travel_plans CASCADE' }
$mon = Start-Process powershell -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile', '-File', (Join-Path $PSScriptRoot 'sysmon.ps1'), '-Out', "reports\$Test-sysmon.csv"
try {
  $started = Get-Date
  $k6p = Start-Process -FilePath $K6 -ArgumentList (@('run', '--quiet') + @($K6Args -split '\s+' | Where-Object { $_ }) + @("tests\$Test-test.js")) -NoNewWindow -Wait -PassThru `
    -RedirectStandardOutput "reports\$Test.txt" -RedirectStandardError "reports\$Test.err"
  "k6 exit=$($k6p.ExitCode) start=$($started.ToString('s')) end=$((Get-Date).ToString('s'))" | Out-File "reports\$Test.exit" -Encoding ascii
} finally {
  Stop-Process -Id $mon.Id -Force -ErrorAction SilentlyContinue
  [void][Win.Power]::SetThreadExecutionState([uint32]2147483648)  # ES_CONTINUOUS: скасувати запит
}
