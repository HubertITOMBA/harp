#Requires -Version 5.1
param(
    [Parameter(Mandatory = $false, Position = 0)]
    [string]$Url = "",

    # Alternative robuste (Citrix/cmd) : URL en Base64 pour eviter le decoupage sur & ?
    [Parameter(Mandatory = $false)]
    [string]$UrlBase64 = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Forcer l'affichage UTF-8 dans la console PowerShell (accents)
try { chcp 65001 | Out-Null } catch {}
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
try { $OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

# Decoder l'URL si fournie en Base64 (chemin recommande depuis launcher-server)
if ([string]::IsNullOrWhiteSpace($Url) -and -not [string]::IsNullOrWhiteSpace($UrlBase64)) {
    try {
        $Url = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($UrlBase64))
    } catch {
        $Url = ""
    }
}

function Hide-LaunchToken([string]$text) {
    if ([string]::IsNullOrEmpty($text)) { return $text }
    $masked = [regex]::Replace($text, '(?i)token=[^&\s]+', 'token=(présent)')
    $masked = [regex]::Replace($masked, '(?i)token%3d[^&\s]+', 'token=(présent)')
    $masked = [regex]::Replace($masked, '(?i)"token"\s*:\s*"[^"]*"', '"token":"(présent)"')
    return $masked
}

# Log de demarrage IMMEDIAT (avant toute autre logique) - toujours tenter TEMP + W: + script
function Write-BootstrapLog([string]$message) {
    $message = Hide-LaunchToken $message
    $stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss.fff')
    $line = "[$stamp] BOOT $message"
    $targets = @(
        $(if (Test-Path "W:\") { "W:\portal\HARP\launcher\logs\launcher.log" } else { $null }),
        $(if ($PSScriptRoot) { Join-Path $PSScriptRoot "logs\launcher.log" } else { $null }),
        (Join-Path $env:TEMP "harp-launcher.log")
    ) | Where-Object { $_ }
    foreach ($file in $targets) {
        try {
            $dir = Split-Path $file -Parent
            if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
            Add-Content -Path $file -Value $line -Encoding UTF8 -ErrorAction Stop
        } catch {}
    }
    try { Write-Host $line -ForegroundColor Cyan } catch {}
}

Write-BootstrapLog "launcher.ps1 demarre PSScriptRoot=$PSScriptRoot UrlLen=$($Url.Length) UrlBase64Len=$($UrlBase64.Length)"

if ([string]::IsNullOrWhiteSpace($Url)) {
    Write-BootstrapLog "ERREUR: aucune URL recue (ni -Url ni -UrlBase64)"
    Write-Host "ERREUR: URL manquante. Relancez via le serveur launcher (mise a jour requise)." -ForegroundColor Red
    Start-Sleep -Seconds 8
    exit 1
}

# Charger la configuration depuis un fichier JSON
# PRIORITÉ: répertoire du script (ex. D:\apps\portal\launcher) > W:\portal > LOCALAPPDATA
function Get-LauncherConfig {
    # PRIORITÉ 1: Répertoire du script (ex. D:\apps\portal\launcher en production)
    if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot "launcher-config.json"))) {
        $configPath = Join-Path $PSScriptRoot "launcher-config.json"
        try {
            $config = Get-Content $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
            return $config
        } catch {
            Write-Host "Erreur lors du chargement de la configuration depuis $PSScriptRoot : $_" -ForegroundColor Yellow
        }
    }
    
    # PRIORITÉ 2: Chercher dans W:\portal\HARP\launcher
    $configPath = "W:\portal\HARP\launcher\launcher-config.json"
    # Si le fichier de config existe dans W:\portal, le charger
    if (Test-Path $configPath) {
        try {
            $config = Get-Content $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
            return $config
        } catch {
            Write-Host "Erreur lors du chargement de la configuration depuis W:\portal: $_" -ForegroundColor Yellow
        }
    }
    
    # PRIORITÉ 3: Si pas trouvé dans W:\portal, chercher dans LOCALAPPDATA
    $configPath = Join-Path $env:LOCALAPPDATA "HARP\launcher\launcher-config.json"
    if (Test-Path $configPath) {
        try {
            $config = Get-Content $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
            return $config
        } catch {
            Write-Host "Erreur lors du chargement de la configuration depuis LOCALAPPDATA: $_" -ForegroundColor Yellow
        }
    }
    
    # Retourner une configuration par défaut
    return @{
        apiUrl = "http://localhost:9352"
        logLevel = "info"
        keepWindowOpenOnError = $true
        keepWindowOpenOnSuccess = $false
        windowCloseDelay = 2
    }
}

$config = Get-LauncherConfig

# URL de base de l'API (priorité : variable d'environnement > fichier config > défaut)
$API_BASE_URL = $env:HARP_API_URL
if (-not $API_BASE_URL) {
    $API_BASE_URL = $config.apiUrl
}
if (-not $API_BASE_URL) {
    # Valeur par défaut pour la production (HTTP en mode test)
    $API_BASE_URL = "http://localhost:9352"
}

function Get-LauncherLogDir {
    # PRIORITE multi-utilisateurs: W:\ (home reseau par user) > dossier du script > LOCALAPPDATA
    $candidates = @(
        "W:\portal\HARP\launcher\logs",
        $(if ($PSScriptRoot) { Join-Path $PSScriptRoot "logs" } else { $null }),
        $(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "HARP\launcher\logs" } else { $null })
    ) | Where-Object { $_ }

    foreach ($dir in $candidates) {
        try {
            $parent = Split-Path $dir -Parent
            # W:\ : accepter si la lettre existe, creer portal\HARP\launcher\logs si besoin
            if ($dir -like "W:\*") {
                if (-not (Test-Path "W:\")) { continue }
            } elseif ($parent -and -not (Test-Path $parent)) {
                continue
            }
            if (-not (Test-Path $dir)) {
                New-Item -ItemType Directory -Path $dir -Force -ErrorAction Stop | Out-Null
            }
            # Test d'ecriture rapide
            $probe = Join-Path $dir ".write-test"
            Set-Content -Path $probe -Value "ok" -ErrorAction Stop
            Remove-Item $probe -Force -ErrorAction SilentlyContinue
            return $dir
        } catch {
            continue
        }
    }
    return $null
}

function Write-Log($message) {
    $message = Hide-LaunchToken ([string]$message)
    try {
        $logDir = Get-LauncherLogDir
        $stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss.fff')
        $logMessage = "[$stamp] $message"
        $files = @()
        if ($logDir) { $files += (Join-Path $logDir 'launcher.log') }
        $files += (Join-Path $env:TEMP "harp-launcher.log")
        foreach ($logFile in ($files | Select-Object -Unique)) {
            try {
                $d = Split-Path $logFile -Parent
                if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
                Add-Content -Path $logFile -Value $logMessage -Encoding UTF8 -ErrorAction SilentlyContinue
            } catch {}
        }
        Write-Host $logMessage -ForegroundColor Cyan
    } catch {
        Write-Host "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss.fff')] $message" -ForegroundColor Cyan
    }
}

function Show-Error($message) {
    $message = Hide-LaunchToken ([string]$message)
    Write-Host "`n========================================" -ForegroundColor Red
    Write-Host "ERREUR: $message" -ForegroundColor Red
    Write-Host "========================================`n" -ForegroundColor Red
    Write-Log "ERREUR: $message"
}

function Get-UserNetId {
    # Essayer de récupérer le netid depuis l'environnement Windows
    # Format: DOMAIN\username ou username
    $currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    if ($currentUser -match '\\') {
        $netid = $currentUser.Split('\')[-1]
    } else {
        $netid = $currentUser
    }
    return $netid
}

function Get-ToolInfoFromAPI($tool, $launchToken) {
    $maxRetries = 3
    $retryDelay = 2 # secondes
    
    # Configuration TLS : Essayer TLS 1.2 d'abord (plus compatible)
    # TLS 1.3 peut causer des problèmes avec certains serveurs/proxies
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Write-Host "TLS 1.2 activé" -ForegroundColor Gray
    } catch {
        Write-Host "Impossible de configurer TLS 1.2, utilisation de la configuration par défaut" -ForegroundColor Yellow
    }
    
    # Désactiver la vérification SSL si nécessaire (pour les certificats auto-signés)
    # Utiliser une classe C# avec une méthode d'instance qui retourne un délégué
    if (-not ([System.Management.Automation.PSTypeName]'TrustAllCertsPolicy').Type) {
        Add-Type @"
            using System.Net;
            using System.Security.Cryptography.X509Certificates;
            public class TrustAllCertsPolicy : ICertificatePolicy {
                public bool CheckValidationResult(
                    ServicePoint srvPoint, X509Certificate certificate,
                    WebRequest request, int certificateProblem) {
                    return true;
                }
            }
"@
    }
    [System.Net.ServicePointManager]::CertificatePolicy = New-Object TrustAllCertsPolicy
    
    # Désactiver la vérification de certificat SSL avec une classe C# qui crée le délégué correctement
    # Utiliser une méthode d'instance au lieu d'une méthode statique pour éviter les problèmes de conversion
    if (-not ([System.Management.Automation.PSTypeName]'TrustAllCertsPolicyCallback').Type) {
        Add-Type @"
            using System.Net.Security;
            using System.Security.Cryptography.X509Certificates;
            public class TrustAllCertsPolicyCallback {
                public bool ValidateCertificate(object sender, X509Certificate certificate, X509Chain chain, SslPolicyErrors sslPolicyErrors) {
                    return true;
                }
            }
"@
    }
    
    # Créer une instance et utiliser sa méthode comme délégué
    try {
        $callbackInstance = New-Object TrustAllCertsPolicyCallback
        $delegateType = [System.Net.Security.RemoteCertificateValidationCallback]
        $delegate = [System.Delegate]::CreateDelegate($delegateType, $callbackInstance, 'ValidateCertificate')
        [System.Net.ServicePointManager]::ServerCertificateValidationCallback = $delegate
    } catch {
        # Si la création du délégué échoue, ignorer silencieusement (certains environnements peuvent avoir des restrictions)
        $sslWarning = Hide-LaunchToken ([string]$_.Exception.Message)
        Write-Host "Avertissement: Impossible de configurer la validation SSL - $sslWarning" -ForegroundColor Yellow
        Write-Log "Avertissement: Validation SSL non configurée - $sslWarning"
    }
    
    if ([string]::IsNullOrWhiteSpace([string]$launchToken)) {
        throw "Jeton de lancement absent. Relancez l'outil depuis le portail."
    }

    # Le jeton porte l'identité et la cible. La query locale n'est pas renvoyée à l'API.
    $apiUrl = "$API_BASE_URL/api/launcher/tool?tool=$([System.Uri]::EscapeDataString($tool))&token=$([System.Uri]::EscapeDataString([string]$launchToken))"
    
    Write-Host "Appel API: $(Hide-LaunchToken $apiUrl)" -ForegroundColor Cyan
    Write-Log "Appel API: $(Hide-LaunchToken $apiUrl)"
    
    # Vérifier si un proxy est configuré
    $proxyUrl = $env:HTTP_PROXY
    if (-not $proxyUrl) {
        $proxyUrl = $env:HTTPS_PROXY
    }
    if ($proxyUrl) {
        Write-Host "Proxy détecté: $proxyUrl" -ForegroundColor Gray
        Write-Log "Proxy détecté: $proxyUrl"
    }
    
    # Configuration de la requête avec timeout et retry
    for ($attempt = 1; $attempt -le $maxRetries; $attempt++) {
        try {
            Write-Host "Tentative $attempt/$maxRetries..." -ForegroundColor Gray
            
            # Utiliser Invoke-RestMethod qui gère mieux TLS/SSL que HttpWebRequest
            $params = @{
                Uri = $apiUrl
                Method = 'Get'
                TimeoutSec = 30
                ErrorAction = 'Stop'
                UseBasicParsing = $true
            }
            
            # Configurer le proxy si disponible
            if ($proxyUrl) {
                try {
                    $proxy = New-Object System.Net.WebProxy($proxyUrl)
                    $params['Proxy'] = $proxy
                    Write-Host "Utilisation du proxy: $proxyUrl" -ForegroundColor Gray
                } catch {
                    Write-Host "Impossible de configurer le proxy, continuation sans proxy" -ForegroundColor Yellow
                }
            }
            
            # Ajouter des headers pour améliorer la compatibilité
            $headers = @{
                'User-Agent' = 'HARP-Launcher/1.0'
                'Accept' = 'application/json'
            }
            $params['Headers'] = $headers
            
            $response = Invoke-RestMethod @params
            
            Write-Host "Réponse API reçue avec succès" -ForegroundColor Green
            Write-Log "Réponse API: $(Hide-LaunchToken ([string]($response | ConvertTo-Json -Compress)))"
            
            return $response
            
        } catch [System.Net.WebException] {
            $webException = $_.Exception
            $statusCode = "Unknown"
            $statusDescription = ""
            
            if ($webException.Response) {
                $statusCode = [int]$webException.Response.StatusCode
                $statusDescription = $webException.Response.StatusDescription
            }
            
            $errorDetails = Hide-LaunchToken "Erreur HTTP: $statusCode $statusDescription - $($webException.Message)"
            
            if ($attempt -lt $maxRetries) {
                Write-Host "Échec de la tentative $attempt. Nouvelle tentative dans $retryDelay secondes..." -ForegroundColor Yellow
                Write-Log "Tentative $attempt échouée: $errorDetails"
                Start-Sleep -Seconds $retryDelay
            } else {
                $errorMsg = "Erreur lors de l'appel API après $maxRetries tentatives: $errorDetails"
                if ($webException.InnerException) {
                    $errorMsg += "`nErreur interne: $(Hide-LaunchToken ([string]$webException.InnerException.Message))"
                }
                $errorMsg = Hide-LaunchToken $errorMsg
                Write-Log $errorMsg
                throw $errorMsg
            }
        } catch {
            $errorMsg = "Erreur lors de l'appel API: $(Hide-LaunchToken ([string]$_.Exception.Message))"
            if ($_.Exception.InnerException) {
                $errorMsg += "`nErreur interne: $(Hide-LaunchToken ([string]$_.Exception.InnerException.Message))"
            }
            $errorMsg = Hide-LaunchToken $errorMsg
            
            if ($attempt -lt $maxRetries) {
                Write-Host "Échec de la tentative $attempt. Nouvelle tentative dans $retryDelay secondes..." -ForegroundColor Yellow
                Write-Log "Tentative $attempt échouée: $errorMsg"
                Start-Sleep -Seconds $retryDelay
            } else {
                Write-Log $errorMsg
                throw $errorMsg
            }
        }
    }
}

try {
    Write-Host "`n=== Launcher PowerShell ===" -ForegroundColor Green
    Write-Log "Launch request: $(Hide-LaunchToken $Url)"
    Write-Host "URL reçue: $(Hide-LaunchToken $Url)" -ForegroundColor Yellow

    if (-not ($Url -match '^mylaunch://')) {
        throw "Protocole invalide. Attendu: mylaunch://, reçu: $($Url.Substring(0, [Math]::Min(20, $Url.Length)))"
    }

    $uri = [System.Uri]::new($Url)
    # Format attendu: mylaunch://<tool>?k=v&...
    $tool = $uri.Host
    Write-Host "Outil détecté: $tool" -ForegroundColor Yellow

    # Parse query
    $query = @{ }
    if ($uri.Query) {
        Write-Host "Paramètres de requête: $(Hide-LaunchToken $uri.Query)" -ForegroundColor Yellow
        $pairs = $uri.Query.TrimStart('?').Split('&') | Where-Object { $_ -ne '' }
        foreach ($pair in $pairs) {
            $kv = $pair.Split('=',2)
            $k = [System.Uri]::UnescapeDataString($kv[0])
            $v = if ($kv.Count -gt 1) { [System.Uri]::UnescapeDataString($kv[1]) } else { '' }
            $query[$k] = $v
            if ($k -eq 'token') {
                Write-Host "  - token = (présent)" -ForegroundColor Gray
            } else {
                Write-Host "  - $k = $v" -ForegroundColor Gray
            }
        }
    } else {
        Write-Host "Aucun paramètre de requête" -ForegroundColor Gray
    }

    # Récupérer le netid (depuis l'URL ou l'environnement Windows)
    $netid = $query['netid']
    if (-not $netid -or [string]::IsNullOrWhiteSpace($netid)) {
        $netid = Get-UserNetId
        Write-Host "NetID récupéré depuis l'environnement Windows: $netid" -ForegroundColor Yellow
    } else {
        Write-Host "NetID depuis l'URL: $netid" -ForegroundColor Yellow
    }

    # Cas spécial: ouvrir une URL dans le navigateur avec port 6000 autorisé (évite ERR_UNSAFE_PORT)
    # Le paramètre 'browser' (chrome, msedge, firefox) est envoyé par le portail pour lancer le même navigateur que l'utilisateur utilise
    if ($tool -eq 'openurl') {
        $targetUrl = $query['url']
        if (-not $targetUrl -or [string]::IsNullOrWhiteSpace($targetUrl)) {
            throw "Le parametre 'url' est requis pour openurl"
        }
        $preferredBrowser = $query['browser']  # chrome | msedge | firefox (détecté côté portail)
        Write-Host "Ouverture de l'URL dans le navigateur (port 6000 autorise)..." -ForegroundColor Cyan
        if ($preferredBrowser) {
            Write-Host "Navigateur demande par le portail: $preferredBrowser" -ForegroundColor Gray
        }
        $chromePaths = @(
            "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
            "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
        )
        $edgePaths = @(
            "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
            "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
        )
        $firefoxPaths = @(
            "$env:ProgramFiles\Mozilla Firefox\firefox.exe",
            "${env:ProgramFiles(x86)}\Mozilla Firefox\firefox.exe"
        )
        $browserExe = $null
        $usePortArg = $true   # --explicitly-allowed-ports=6000 pour Chromium (Chrome/Edge)
        $isFirefox = $false
        if ($preferredBrowser -eq 'chrome') {
            foreach ($p in $chromePaths) { if (Test-Path -LiteralPath $p) { $browserExe = $p; break } }
        } elseif ($preferredBrowser -eq 'msedge') {
            foreach ($p in $edgePaths) { if (Test-Path -LiteralPath $p) { $browserExe = $p; break } }
        } elseif ($preferredBrowser -eq 'firefox') {
            foreach ($p in $firefoxPaths) { if (Test-Path -LiteralPath $p) { $browserExe = $p; $usePortArg = $false; $isFirefox = $true; break } }
        }
        if (-not $browserExe) {
            foreach ($p in $chromePaths) { if (Test-Path -LiteralPath $p) { $browserExe = $p; break } }
        }
        if (-not $browserExe) {
            foreach ($p in $edgePaths) { if (Test-Path -LiteralPath $p) { $browserExe = $p; break } }
        }
        if (-not $browserExe) {
            foreach ($p in $firefoxPaths) { if (Test-Path -LiteralPath $p) { $browserExe = $p; $usePortArg = $false; $isFirefox = $true; break } }
        }
        if (-not $browserExe) {
            throw "Aucun navigateur (Chrome, Edge, Firefox) n'a ete trouve. Installez l'un d'entre eux."
        }
        # Firefox : profil dédié avec port 6000 autorisé (network.security.ports.banned.override)
        $firefoxProfilePath = $null
        if ($isFirefox) {
            $firefoxProfilePath = Join-Path $env:LOCALAPPDATA "HARP\firefox-port6000-profile"
            if (-not (Test-Path $firefoxProfilePath)) {
                New-Item -ItemType Directory -Path $firefoxProfilePath -Force | Out-Null
            }
            $userJsPath = Join-Path $firefoxProfilePath "user.js"
            $userJsContent = "user_pref(""network.security.ports.banned.override"", ""6000"");"
            if (-not (Test-Path $userJsPath) -or (Get-Content $userJsPath -Raw) -ne $userJsContent) {
                Set-Content -Path $userJsPath -Value $userJsContent -Encoding UTF8
            }
        }
        if ($usePortArg) {
            $portArg = "--explicitly-allowed-ports=6000"
            Write-Log "Lancement navigateur: $browserExe $portArg $(Hide-LaunchToken ([string]$targetUrl))"
            Start-Process -FilePath $browserExe -ArgumentList $portArg, $targetUrl
        } elseif ($firefoxProfilePath) {
            Write-Log "Lancement Firefox (profil port 6000): $browserExe -profile `"$firefoxProfilePath`" $(Hide-LaunchToken ([string]$targetUrl))"
            Start-Process -FilePath $browserExe -ArgumentList "-profile", $firefoxProfilePath, $targetUrl
        } else {
            Write-Log "Lancement navigateur: $browserExe $(Hide-LaunchToken ([string]$targetUrl))"
            Start-Process -FilePath $browserExe -ArgumentList $targetUrl
        }
        Write-Host "Navigateur lance avec l'URL (port 6000 autorise)" -ForegroundColor Green
        Write-Log "Succes: URL ouverte dans le navigateur"
        if (-not $config.keepWindowOpenOnSuccess) {
            $delay = if ($config.windowCloseDelay) { $config.windowCloseDelay } else { 2 }
            Start-Sleep -Seconds $delay
        } else {
            $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
        }
        exit 0
    }

    # Récupérer les informations de l'outil depuis l'API
    Write-Host "Récupération des informations de l'outil depuis la base de données..." -ForegroundColor Cyan
    $launchToken = $query['token']
    $toolInfo = Get-ToolInfoFromAPI -tool $tool -launchToken $launchToken
    
    if (-not $toolInfo -or -not $toolInfo.success) {
        throw "Impossible de récupérer les informations de l'outil '$tool' depuis la base de données"
    }

    $exe = $toolInfo.path
    $cmdarg = $toolInfo.cmdarg
    $pkeyfile = if ($toolInfo.PSObject.Properties['pkeyfile']) { $toolInfo.pkeyfile } else { $null }
    
    Write-Host "Informations récupérées:" -ForegroundColor Green
    Write-Host "  - Chemin: $exe" -ForegroundColor Gray
    Write-Host "  - Arguments par défaut: $(Hide-LaunchToken ([string]$cmdarg))" -ForegroundColor Gray
    if ($pkeyfile) {
        Write-Host "  - Clé SSH: $pkeyfile" -ForegroundColor Gray
    }
    # Tracer aliasql et l'utilisateur pour SQL*Plus (diagnostic production)
    if ($tool -eq 'sqlplus') {
        $aliasqlParam = $null
        if ($query.ContainsKey('aliasql')) {
            $aliasqlParam = $query['aliasql']
        }
        Write-Host "  - Alias SQL*Net (aliasql): $aliasqlParam" -ForegroundColor Gray
        Write-Log "SQLPLUS: netid=$netid aliasql=$aliasqlParam exe=$exe cmdarg=$cmdarg"
    }

    # PeopleSoft client (pside / psdmt) : tracer ptversion et chemin final
    if ($tool -eq 'pside' -or $tool -eq 'psdmt') {
        $ptv = $null
        if ($query.ContainsKey('ptversion')) { $ptv = $query['ptversion'] }
        Write-Host "  - Version PTools (ptversion): $ptv" -ForegroundColor Gray
        Write-Log "PEOPLESOFT: tool=$tool ptversion=$ptv exe=$exe cmdarg=$cmdarg"
    }
    
    if (-not (Test-Path -LiteralPath $exe)) {
        $ptHint = ""
        if ($query.ContainsKey('ptversion')) {
            $ptHint = " (ptversion=$($query['ptversion']))"
        }
        throw "Exécutable introuvable: $exe$ptHint"
    }
    Write-Host "Exécutable trouvé: OK" -ForegroundColor Green

    # Construire les arguments selon le type d'outil
    $argArray = @()
    
    # Pour PuTTY, construire les arguments spécifiques
    # Ordre recommande: -ssh -P <port> -i <key> user@host
    if ($tool -eq 'putty') {
        $argArray += '-ssh'
        if ($toolInfo.targetBound -ne $true) {
            throw "PuTTY refuse : la reponse du portail n'est pas une cible signee"
        }

        $sshkey = $pkeyfile
        if ($sshkey -and -not [string]::IsNullOrWhiteSpace([string]$sshkey)) {
            $argArray += '-i'
            $argArray += [string]$sshkey
        }

        $hostValue = [string]$toolInfo.launchHost
        $userValue = [string]$toolInfo.netid
        if ([string]::IsNullOrWhiteSpace($hostValue) -or [string]::IsNullOrWhiteSpace($userValue)) {
            throw "Cible PuTTY signee incomplete"
        }
        $argArray += "${userValue}@${hostValue}"

        Write-Log "PUTTY args: $($argArray -join ' ')"
    } else {
        # sqlplus, pside, psdmt, filezilla et sqldeveloper : cmdarg vient uniquement de l'API.
        if ($cmdarg -and $cmdarg.Trim() -ne '') {
            $cmdargParts = $cmdarg.Trim().Split(' ') | Where-Object { $_ -ne '' }
            foreach ($part in $cmdargParts) {
                $argArray += $part
            }
        }
    }
    
    # S'assurer que $argArray est un tableau plat (NE PAS utiliser $args qui est réservé)
    $processArgs = @()
    if ($null -ne $argArray) {
        if ($argArray -is [System.Array]) {
            foreach ($item in $argArray) {
                if ($item -is [System.Array]) {
                    $processArgs += $item
                } else {
                    $processArgs += $item
                }
            }
        } else {
            $processArgs += $argArray
        }
    }
    
    Write-Host "Arguments construits: $(Hide-LaunchToken (($processArgs | ForEach-Object { [string]$_ }) -join ' '))" -ForegroundColor Yellow
    Write-Host "Nombre d'arguments: $($processArgs.Count)" -ForegroundColor Yellow
    foreach ($arg in $processArgs) {
        Write-Host "  - Argument: '$(Hide-LaunchToken ([string]$arg))' (type: $($arg.GetType().Name))" -ForegroundColor Gray
    }

    # Memoriser les processus SQL Developer existants dans cette session avant lancement.
    $sqlDevSessionId = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
    $sqlDevPreviousPids = @()
    if ($tool -eq 'sqldeveloper') {
        $sqlDevPreviousPids = @(Get-Process -Name 'sqldeveloper64W' -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $sqlDevSessionId } | ForEach-Object { $_.Id })
    }

    Write-Log "Launching: $exe $(Hide-LaunchToken (($processArgs | ForEach-Object { [string]$_ }) -join ' '))"

    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $exe
    $startInfo.UseShellExecute = $false
    $startInfo.RedirectStandardOutput = $false
    $startInfo.RedirectStandardError = $false
    $startInfo.CreateNoWindow = $false
    
    # Construire la ligne de commande complète avec échappement correct
    $argumentString = ""
    foreach ($a in $processArgs) {
        if ($null -ne $a -and $a -ne '') {
            $argStr = [string]$a
            # Toujours entourer de guillemets pour éviter les problèmes d'interprétation
            $argumentString += " `"$argStr`""
        }
    }
    $startInfo.Arguments = $argumentString.Trim()
    
    Write-Host "Commande complete: $exe $(Hide-LaunchToken ([string]$startInfo.Arguments))" -ForegroundColor Cyan

    Write-Host "Lancement de l'application..." -ForegroundColor Green

    # Filtrer les arguments null/vides : Start-Process -ArgumentList n'accepte pas une liste vide ou contenant null
    $validArgs = @($processArgs | Where-Object { $null -ne $_ -and [string]$_ -ne '' })

    # Utiliser Start-Process au lieu de Process.Start pour un meilleur contrôle
    try {
        if ($validArgs.Count -gt 0) {
            $proc = Start-Process -FilePath $exe -ArgumentList $validArgs -PassThru -NoNewWindow:$false
        } else {
            $proc = Start-Process -FilePath $exe -PassThru -NoNewWindow:$false
        }
        if (-not $proc) {
            throw "Échec du lancement: Start-Process a retourné null"
        }
        
        Write-Host "Application lancée avec succès (PID: $($proc.Id))" -ForegroundColor Green
        Write-Log "Succès: Application lancée (PID: $($proc.Id))"
        
        # Attendre un peu pour voir si le processus démarre correctement
        Start-Sleep -Milliseconds 500
        $processEnded = $proc.HasExited
        if ($processEnded -and $tool -eq 'sqldeveloper') {
            # SQL Developer peut transférer son démarrage à sqldeveloper64W.exe.
            # Ne considérer comme succès que le processus de la même session Citrix.
            $sqlDevNewProcesses = @()
            for ($attempt = 0; $attempt -le 12; $attempt++) {
                $sqlDevNewProcesses = @(Get-Process -Name 'sqldeveloper64W' -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $sqlDevSessionId -and $_.Id -notin $sqlDevPreviousPids })
                if ($sqlDevNewProcesses.Count -gt 0) { break }
                if ($attempt -lt 12) { Start-Sleep -Milliseconds 250 }
            }
            if ($sqlDevNewProcesses.Count -gt 0) {
                Write-Log "SQL Developer: nouveau processus secondaire detecte dans la session $sqlDevSessionId"
                $processEnded = $false
            }
        }
        if ($processEnded) {
            Write-Host "ATTENTION: Le processus s'est terminé immédiatement (Code de sortie: $($proc.ExitCode))" -ForegroundColor Yellow
            Write-Log "ATTENTION: Processus terminé immédiatement (Code: $($proc.ExitCode))"
            Write-Host "`nAppuyez sur une touche pour fermer cette fenêtre..." -ForegroundColor Yellow
            $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
            exit 1
        }
    } catch {
        Write-Host "Erreur lors du lancement avec Start-Process: $(Hide-LaunchToken ([string]$_))" -ForegroundColor Red
        # Essayer avec Process.Start comme fallback
        Write-Host "Tentative avec Process.Start..." -ForegroundColor Yellow
        try {
            $proc = [System.Diagnostics.Process]::Start($startInfo)
            if (-not $proc) { 
                throw "Échec du lancement: Process.Start a retourné null"
            }
            Write-Host "Application lancée avec Process.Start (PID: $($proc.Id))" -ForegroundColor Green
        } catch {
            # Si les deux méthodes échouent, relancer l'erreur pour le catch principal
            throw $_
        }
    }
    
    # En cas de succès, gérer la fermeture de la fenêtre selon la configuration
    if ($config.keepWindowOpenOnSuccess) {
        Write-Host "`nAppuyez sur une touche pour fermer cette fenêtre..." -ForegroundColor Cyan
        $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
    } else {
        $delay = if ($config.windowCloseDelay) { $config.windowCloseDelay } else { 2 }
        Write-Host "`nFermeture de la fenêtre dans $delay secondes..." -ForegroundColor Gray
        Start-Sleep -Seconds $delay
    }
    
    # Si DEBUG est activé via variable d'environnement, garder la fenêtre ouverte
    if ($env:HARP_LAUNCHER_DEBUG -eq "1") {
        Write-Host "Mode DEBUG activé - Appuyez sur une touche pour fermer cette fenêtre..." -ForegroundColor Cyan
        $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
    }
    
    exit 0
}
catch {
    $errorMsg = Hide-LaunchToken ([string]$_.Exception.Message)
    $errorDetails = Hide-LaunchToken ([string]$_.Exception.ToString())
    
    Show-Error $errorMsg
    Write-Host "Détails de l'erreur:" -ForegroundColor Red
    Write-Host $errorDetails -ForegroundColor Red
    
    # Essayer d'afficher une MessageBox, mais ne pas bloquer si ça échoue
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show(
            "Lancement échoué: $errorMsg`n`nConsultez la console pour plus de détails.", 
            'Launcher - Erreur', 
            'OK', 
            'Error'
        ) | Out-Null
    } catch {
        Write-Host "Impossible d'afficher la MessageBox (normal si exécution non-interactive)" -ForegroundColor Yellow
    }
    
    # Gérer la fermeture de la fenêtre selon la configuration
    if ($config.keepWindowOpenOnError) {
        Write-Host "`nAppuyez sur une touche pour fermer cette fenêtre..." -ForegroundColor Yellow
        $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
    } else {
        $delay = if ($config.windowCloseDelay) { $config.windowCloseDelay } else { 5 }
        Write-Host "`nFermeture de la fenêtre dans $delay secondes..." -ForegroundColor Yellow
        Start-Sleep -Seconds $delay
    }
    
    exit 1
}


