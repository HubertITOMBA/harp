@echo off
REM Start HARP launcher server - port PAR UTILISATEUR (8800-8999), ASCII only
REM Set VISIBLE=1 to show the PowerShell window (debug)

setlocal

set "LAUNCHER_DIR="
set "SERVER_SCRIPT="

if exist "%~dp0launcher-server.ps1" (
    set "LAUNCHER_DIR=%~dp0"
    set "SERVER_SCRIPT=%~dp0launcher-server.ps1"
    goto :found
)

if exist "D:\apps\portal\launcher\launcher-server.ps1" (
    set "LAUNCHER_DIR=D:\apps\portal\launcher"
    set "SERVER_SCRIPT=D:\apps\portal\launcher\launcher-server.ps1"
    goto :found
)

if exist "D:\apps\portail\launcher\launcher-server.ps1" (
    set "LAUNCHER_DIR=D:\apps\portail\launcher"
    set "SERVER_SCRIPT=D:\apps\portail\launcher\launcher-server.ps1"
    goto :found
)

if exist "W:\portal\HARP\launcher\launcher-server.ps1" (
    set "LAUNCHER_DIR=W:\portal\HARP\launcher"
    set "SERVER_SCRIPT=W:\portal\HARP\launcher\launcher-server.ps1"
    goto :found
)

if exist "%LOCALAPPDATA%\HARP\launcher\launcher-server.ps1" (
    set "LAUNCHER_DIR=%LOCALAPPDATA%\HARP\launcher"
    set "SERVER_SCRIPT=%LOCALAPPDATA%\HARP\launcher\launcher-server.ps1"
    goto :found
)

echo ERREUR: Le serveur launcher n'est pas installe
pause
exit /b 1

:found
if not exist "%SERVER_SCRIPT%" (
    echo ERREUR: launcher-server.ps1 introuvable: %SERVER_SCRIPT%
    pause
    exit /b 1
)

echo Dossier launcher: %LAUNCHER_DIR%
echo TEMP session: %TEMP%
echo USER: %USERNAME%
echo.
echo NOTE: demarre le serveur HTTP sur un PORT DEDIE a votre user (8800-8999).
echo       Ne lance PAS Putty. Putty se lance depuis le PORTAIL.
echo.

REM Controle HEALTH sur 31 ports: statut ok, identite texte, unicite.
REM Codes: 0 pret, 10 absence prouvee, 11 aucun apres, 20/21 ambigu, 30/31 technique, 40/41 indetermine.
set "HARP_PROBE_PHASE=before"
call :harp_probe
if "%HARP_PROBE%"=="0" goto :already_running
if "%HARP_PROBE%"=="10" goto :start_server
if "%HARP_PROBE%"=="20" goto :ambiguous_before
if "%HARP_PROBE%"=="40" goto :indeterminate_before
goto :technical_before

:start_server
echo Demarrage du serveur launcher...
if /I "%VISIBLE%"=="1" (
    start "HARP-Launcher-Server" powershell.exe -ExecutionPolicy Bypass -NoExit -File "%SERVER_SCRIPT%"
) else (
    start "HARP-Launcher-Server" powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File "%SERVER_SCRIPT%"
)

echo Attente du demarrage (4s)...
timeout /t 4 /nobreak >nul

set "HARP_PROBE_PHASE=after"
call :harp_probe
echo.
echo Fichier port: W:\portal\HARP\launcher\launcher.port
echo Logs:         W:\portal\HARP\launcher\logs\server.log
echo               %TEMP%\harp-launcher-server.log
echo.
if /I not "%NO_PAUSE%"=="1" (
    timeout /t 12 /nobreak
)
set "HARP_EXIT=%HARP_PROBE%"
if not "%HARP_PROBE%"=="0" if not "%HARP_PROBE%"=="11" if not "%HARP_PROBE%"=="21" if not "%HARP_PROBE%"=="41" set "HARP_EXIT=31"
endlocal & exit /b %HARP_EXIT%

:already_running
echo.
echo [OK] Votre launcher tourne deja. Pret pour le portail.
echo Logs: W:\portal\HARP\launcher\logs\
echo Port:  W:\portal\HARP\launcher\launcher.port
if /I not "%NO_PAUSE%"=="1" timeout /t 10 /nobreak
endlocal & exit /b 0

:ambiguous_before
echo.
echo AMBIGU: plusieurs launchers correspondent a cet utilisateur. Aucun demarrage.
echo Logs: W:\portal\HARP\launcher\logs\
if /I not "%NO_PAUSE%"=="1" timeout /t 12 /nobreak
endlocal & exit /b 20

:indeterminate_before
echo.
echo INDETERMINE: sondage incomplet ou ambigu. Aucun demarrage.
echo Logs: W:\portal\HARP\launcher\logs\
if /I not "%NO_PAUSE%"=="1" timeout /t 12 /nobreak
endlocal & exit /b 40
:technical_before
echo.
echo ERREUR technique: detection launcher interrompue. Aucun demarrage.
echo Code: %HARP_PROBE%
echo Logs: W:\portal\HARP\launcher\logs\
if /I not "%NO_PAUSE%"=="1" timeout /t 12 /nobreak
endlocal & exit /b 30

:harp_probe
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';function ConvertTo-HarpUser($v){if($v -isnot [string]){return ''};$n=$v.Split('\')[-1].Trim();if($n.Length -eq 0){return ''};return $n.ToLowerInvariant()};function Get-HarpPorts($raw){$u=[string]$raw;if($u -match '\\'){$u=$u.Split('\')[-1]};$u=$u.ToLower();$s=0;foreach($c in $u.ToCharArray()){$s+=[int]$c};$b=8800+($s%%200);$ps=New-Object System.Collections.Generic.List[int];for($i=0;$i -le 30;$i++){$p=$b+$i;if($p -gt 8999){$p=8800+(($p-8800)%%200)};$ps.Add($p)};return @{b=$b;ps=$ps}};function Get-WebFailureKind($type,$status,$socket){$st=[int]$status;$sk=[int]$socket;if($type -eq 'technical'){return 'technical'};if($type -eq 'socket'){if($sk -eq 10061){return 'refused'};if($sk -eq 10060){return 'timeout'};return 'indeterminate'};if($type -eq 'web'){if($st -eq 7){return 'invalid'};if($st -eq 14 -or $sk -eq 10060){return 'timeout'};if($st -eq 6){return 'indeterminate'};if($sk -eq 10061){return 'refused'};return 'indeterminate'};return 'indeterminate'};function ConvertTo-SurveyItem($row){if($null -eq $row){return @{state='unfinished'}};if($row.state -eq 'unfinished' -or $row.state -eq 'technical'){return @{state=$row.state}};if($row.state -eq 'fail'){return @{state=(Get-WebFailureKind $row.type $row.status $row.socket)}};if($row.state -eq 'http'){try{if([string]::IsNullOrWhiteSpace([string]$row.body)){return @{state='invalid'}};$obj=$row.body|ConvertFrom-Json;return @{state='http';status=$obj.status;user=$obj.user}}catch{return @{state='invalid'}}};return @{state='indeterminate'}};function Add-SurveyRow($map,$port,$item){$key=[int]$port;if(-not $map.ContainsKey($key)){$map[$key]=New-Object System.Collections.Generic.List[object]};[void]$map[$key].Add($item)};function Import-ProbeOutput($map,$port,$ps,$handle){try{$rows=@($ps.EndInvoke($handle));if($rows.Count -eq 0){Add-SurveyRow $map $port @{state='technical'}}else{foreach($row in $rows){if($null -ne $row){Add-SurveyRow $map $port (ConvertTo-SurveyItem $row)}}}}catch{Add-SurveyRow $map $port @{state='technical'}}};function Get-BudgetAction($elapsed,$budget,$completed){if($completed){return 'collect'};if([int]$elapsed -ge [int]$budget){return 'abort'};return 'wait'};function Get-ProbeCleanup($done){if($done){return 'dispose'};return 'stop-then-dispose'};function Resolve-HarpSurvey($raw,$map){try{$me=ConvertTo-HarpUser $raw;if(-not $me -or $null -eq $map){return @{c=30;ps=@();me=''}};$matches=New-Object System.Collections.Generic.List[int];$blocking=$false;foreach($p in (Get-HarpPorts $raw).ps){if(-not $map.ContainsKey([int]$p)){$blocking=$true;continue};$bucket=$map[[int]$p];if($null -eq $bucket -or [int]$bucket.Count -ne 1){$blocking=$true;continue};$it=$bucket[0];if([string]$it.state -eq 'refused'){continue};if([string]$it.state -eq 'http'){$status=$it.status;if($status -isnot [string] -or $status.Trim().ToLowerInvariant() -ne 'ok'){$blocking=$true;continue};$who=ConvertTo-HarpUser $it.user;if(-not $who){$blocking=$true;continue};if($who -eq $me){$matches.Add([int]$p)};continue};$blocking=$true};if($matches.Count -ge 2){return @{c=20;ps=@($matches);me=$me}};if($blocking){return @{c=40;ps=@($matches);me=$me}};if($matches.Count -eq 1){return @{c=0;ps=@($matches);me=$me}};return @{c=10;ps=@();me=$me}}catch{return @{c=30;ps=@();me=''}}};try{$phase=[string]$env:HARP_PROBE_PHASE;$raw=[string]$env:USERNAME;if(-not (ConvertTo-HarpUser $raw)){Write-Host 'ERREUR technique: identite Windows absente';if($phase -eq 'after'){exit 31};exit 30};$info=Get-HarpPorts $raw;[System.Net.ServicePointManager]::DefaultConnectionLimit=64;[System.Net.ServicePointManager]::Expect100Continue=$false;$bag=[System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList));$pool=[runspacefactory]::CreateRunspacePool(1,31);$pool.Open();$work=@();foreach($p in $info.ps){$req=[System.Net.HttpWebRequest][System.Net.WebRequest]::Create(('http://localhost:'+$p+'/health'));$req.Timeout=5000;$req.ReadWriteTimeout=1000;$req.Method='GET';$req.KeepAlive=$false;$req.AllowAutoRedirect=$false;$req.Proxy=$null;[void]$bag.Add($req);$ps=[powershell]::Create();$ps.RunspacePool=$pool;[void]$ps.AddScript({param($port,$req)try{$resp=$req.GetResponse();if([int]$resp.StatusCode -ne 200){try{$resp.Close()}catch{};return @{port=$port;state='fail';body='';type='web';status=7;socket=0}};try{$reader=New-Object System.IO.StreamReader($resp.GetResponseStream());$body=$reader.ReadToEnd();$reader.Dispose();$resp.Close();return @{port=$port;state='http';body=$body;type='';status=0;socket=0}}catch{try{$resp.Close()}catch{};return @{port=$port;state='invalid';body='';type='';status=0;socket=0}}}catch{$ex=$_.Exception;if($ex.InnerException -is [System.Net.WebException]){$ex=$ex.InnerException}elseif($ex.InnerException -is [System.Net.Sockets.SocketException] -and $ex -isnot [System.Net.Sockets.SocketException]){$ex=$ex.InnerException};$type='other';$status=-1;$socket=-1;if($ex -is [System.Net.WebException]){$type='web';$status=[int]$ex.Status;if($ex.InnerException -is [System.Net.Sockets.SocketException]){$socket=[int]$ex.InnerException.SocketErrorCode}}elseif($ex -is [System.Net.Sockets.SocketException]){$type='socket';$socket=[int]$ex.SocketErrorCode};return @{port=$port;state='fail';body='';type=$type;status=$status;socket=$socket}}}).AddArgument([int]$p).AddArgument($req);$work+=@{ps=$ps;h=$ps.BeginInvoke();port=[int]$p;got=$false}};$map=@{};$budget=6000;$limit=6400;$sw=[Diagnostics.Stopwatch]::StartNew();foreach($w in $work){$done=$w.h.IsCompleted;$action=Get-BudgetAction ([int]$sw.ElapsedMilliseconds) $budget $done;if($action -eq 'wait'){$left=$budget-[int]$sw.ElapsedMilliseconds;if($left -lt 1){$left=1};if($w.h.AsyncWaitHandle.WaitOne($left)){$done=$true}};if($done){Import-ProbeOutput $map $w.port $w.ps $w.h;$w.got=$true}};foreach($req in @($bag)){try{if($null -ne $req){$req.Abort()}}catch{}};foreach($w in $work){if($w.got){continue};$left=$limit-[int]$sw.ElapsedMilliseconds;if($left -lt 0){$left=0};$done=$w.h.IsCompleted;if(-not $done -and $left -gt 0 -and $w.h.AsyncWaitHandle.WaitOne($left)){$done=$true};if($done){Import-ProbeOutput $map $w.port $w.ps $w.h;$w.got=$true}};foreach($w in $work){if((Get-ProbeCleanup $w.got) -eq 'stop-then-dispose'){try{$w.ps.Stop()}catch{}};if(-not $map.ContainsKey([int]$w.port) -or $map[[int]$w.port].Count -eq 0){Add-SurveyRow $map $w.port @{state='unfinished'}};try{$w.ps.Dispose()}catch{}};try{$pool.Close()}catch{};try{$pool.Dispose()}catch{};foreach($p in $info.ps){if(-not $map.ContainsKey([int]$p) -or $map[[int]$p].Count -eq 0){Add-SurveyRow $map $p @{state='unfinished'}}};$result=Resolve-HarpSurvey $raw $map;$c=[int]$result.c;if($phase -eq 'after'){if($c -eq 10){$c=11}elseif($c -eq 20){$c=21}elseif($c -eq 40){$c=41}elseif($c -ne 0){$c=31}};$list=($result.ps -join ',');if($c -eq 0){Write-Host $(if($phase -eq 'after'){'HEALTH OK port='+$result.ps[0]+' user='+$result.me}else{'DEJA ACTIF port='+$result.ps[0]+' user='+$result.me});exit 0};if($c -eq 10){Write-Host 'Aucun launcher correspondant - demarrage...';exit 10};if($c -eq 11){Write-Host 'HEALTH ECHEC: aucun launcher correspondant';exit 11};if($c -eq 20 -or $c -eq 21){Write-Host ('AMBIGU ports='+$list);exit $c};if($c -eq 40 -or $c -eq 41){Write-Host ('INDETERMINE code='+$c);exit $c};Write-Host 'ERREUR technique detection launcher';if($phase -eq 'after'){exit 31};exit 30}catch{Write-Host 'ERREUR technique detection launcher';if([string]$env:HARP_PROBE_PHASE -eq 'after'){exit 31};exit 30}"
set "HARP_PROBE=%ERRORLEVEL%"
goto :eof
