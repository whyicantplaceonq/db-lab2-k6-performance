# Вибірка ресурсів під час тестів: node (API на порту 4567), postgres, k6, завантаження ЦП.
# Використання: powershell -File scripts/sysmon.ps1 -Out results/endurance-sysmon.csv [-Interval 5] [-Port 4567]
param(
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$Interval = 5,
  [int]$Port = 4567
)
$dir = Split-Path -Parent $Out
if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
'time,cpu_total_pct,mem_free_mb,api_ws_mb,api_cpu_s,api_handles,pg_procs,pg_ws_mb,k6_ws_mb,k6_cpu_s' | Out-File -Encoding ascii $Out
while ($true) {
  $apiPid = (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
  $api = if ($apiPid) { Get-Process -Id $apiPid -ErrorAction SilentlyContinue }
  $pg = Get-Process -Name postgres -ErrorAction SilentlyContinue
  $k6 = Get-Process -Name k6 -ErrorAction SilentlyContinue
  $cpu = (Get-Counter '\Processor(_Total)\% Processor Time' -ErrorAction SilentlyContinue).CounterSamples[0].CookedValue
  $free = (Get-Counter '\Memory\Available MBytes' -ErrorAction SilentlyContinue).CounterSamples[0].CookedValue
  $line = '{0},{1:N1},{2:N0},{3:N1},{4:N1},{5},{6},{7:N1},{8:N1},{9:N1}' -f (Get-Date -Format 'yyyy-MM-ddTHH:mm:ss'),
    $cpu, $free,
    $(if ($api) { $api.WorkingSet64 / 1MB } else { 0 }), $(if ($api) { $api.CPU } else { 0 }), $(if ($api) { $api.HandleCount } else { 0 }),
    @($pg).Count, $(if ($pg) { ($pg | Measure-Object WorkingSet64 -Sum).Sum / 1MB } else { 0 }),
    $(if ($k6) { ($k6 | Measure-Object WorkingSet64 -Sum).Sum / 1MB } else { 0 }), $(if ($k6) { ($k6 | Measure-Object CPU -Sum).Sum } else { 0 })
  $line = $line -replace ',(\d+),(\d+)', ',$1,$2'
  Add-Content -Encoding ascii -Path $Out -Value ($line -replace ' ', '')
  Start-Sleep -Seconds $Interval
}
