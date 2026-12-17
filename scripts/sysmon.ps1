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
$inv = [System.Globalization.CultureInfo]::InvariantCulture
function F($v, $fmt = 'F1') { ([double]$v).ToString($fmt, $inv) }
while ($true) {
  $apiPid = (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
  $api = if ($apiPid) { Get-Process -Id $apiPid -ErrorAction SilentlyContinue }
  $pg = Get-Process -Name postgres -ErrorAction SilentlyContinue
  $k6 = Get-Process -Name k6 -ErrorAction SilentlyContinue
  $cpu = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
  $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1KB
  $apiWs = if ($api) { $api.WorkingSet64 / 1MB } else { 0 }
  $apiCpu = if ($api) { $api.CPU } else { 0 }
  $apiH = if ($api) { $api.HandleCount } else { 0 }
  $pgWs = if ($pg) { ($pg | Measure-Object WorkingSet64 -Sum).Sum / 1MB } else { 0 }
  $k6Ws = if ($k6) { ($k6 | Measure-Object WorkingSet64 -Sum).Sum / 1MB } else { 0 }
  $k6Cpu = if ($k6) { ($k6 | Measure-Object CPU -Sum).Sum } else { 0 }
  $line = (Get-Date -Format 'yyyy-MM-ddTHH:mm:ss') + ',' + (F $cpu) + ',' + (F $free 'F0') + ',' + (F $apiWs) + ',' + (F $apiCpu) + ',' + $apiH + ',' + @($pg).Count + ',' + (F $pgWs) + ',' + (F $k6Ws) + ',' + (F $k6Cpu)
  Add-Content -Encoding ascii -Path $Out -Value $line
  Start-Sleep -Seconds $Interval
}
