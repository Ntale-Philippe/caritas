# Installe l'appli sur cet ordinateur, sans internet et sans rien télécharger.
# La fenêtre prête les fichiers au navigateur une seule fois ; ensuite l'appli marche toute seule.
param(
  [int]$Port = 8026, # ne jamais changer : les pointages sont liés à cette adresse
  [string]$Bureau = [Environment]::GetFolderPath('Desktop'),
  [string]$Reserve = (Join-Path $env:LOCALAPPDATA 'Repas chauds'),
  [switch]$SansOuvrir
)
$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'Repas chauds - installation'
$adresse = "http://localhost:$Port/"
$appli = Join-Path $PSScriptRoot 'appli'
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.png' = 'image/png'; '.webmanifest' = 'application/manifest+json' }

function Navigateur($raccourci) {
  # Déjà installée : on garde le même navigateur, car les pointages sont dedans.
  if (Test-Path -LiteralPath $raccourci) {
    $c = (New-Object -ComObject WScript.Shell).CreateShortcut($raccourci).TargetPath
    if ($c -and (Test-Path -LiteralPath $c)) { return $c }
  }
  $trouver = { param($nom) foreach ($r in 'HKCU:', 'HKLM:') {
    $c = (Get-ItemProperty "$r\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$nom" -ErrorAction SilentlyContinue).'(default)'
    if ($c -and (Test-Path -LiteralPath $c.Trim('"'))) { return $c.Trim('"') } } }
  $edge = & $trouver 'msedge.exe'; $chrome = & $trouver 'chrome.exe'
  $choix = (Get-ItemProperty 'HKCU:\SOFTWARE\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice' -ErrorAction SilentlyContinue).ProgId
  if ($chrome -and ($choix -like 'Chrome*' -or -not $edge)) { return $chrome }
  return $edge
}

try {
  # Seuls les fichiers de l'appli sont donnés, rien d'autre de l'ordinateur.
  $sw = [IO.File]::ReadAllText((Join-Path $appli 'sw.js'))
  $liste = [regex]::Matches([regex]::Match($sw, '(?s)FICHIERS = \[(.*?)\]').Groups[1].Value, "'([^']+)'") | ForEach-Object { $_.Groups[1].Value -replace '^\./$', '' }
  $permis = @{ 'sw.js' = 'sw.js' }
  foreach ($f in $liste) { if ($f) { $permis[$f] = $f } else { $permis[''] = 'index.html' } }

  $serveur = New-Object System.Net.HttpListener
  $serveur.Prefixes.Add($adresse)
  try { $serveur.Start() } catch { throw "L'appli est déjà en cours d'installation dans une autre fenêtre. Ferme l'autre fenêtre noire, puis recommence." }

  $raccourci = Join-Path $Bureau 'Repas chauds.lnk'
  $navigateur = Navigateur $raccourci
  if (-not $navigateur) { throw "Je ne trouve ni Edge ni Chrome sur cet ordinateur." }
  [void](New-Item -ItemType Directory -Force -Path $Reserve)
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'icone.ico') -Destination $Reserve -Force

  Write-Host "`n  Installation de l'appli Repas chauds...`n  Ne ferme pas encore cette fenêtre.`n"
  if (-not $SansOuvrir) { Start-Process -FilePath $navigateur -ArgumentList "--app=$adresse" }

  $annexes = '^(icones/|manifest)' # Windows peut les redemander tout seul
  $restent = $null; $dernier = $null; $pret = $false; $debut = Get-Date
  $attente = $serveur.GetContextAsync()
  while ($true) {
    if ($attente.Wait(300)) {
      $ctx = $attente.Result
      $attente = $serveur.GetContextAsync()
      $nom = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
      $rep = $ctx.Response
      try {
        if ($permis.ContainsKey($nom)) {
          $octets = [IO.File]::ReadAllBytes((Join-Path $appli $permis[$nom]))
          $rep.ContentType = $types[[IO.Path]::GetExtension($permis[$nom])]
          $rep.Headers['Cache-Control'] = 'no-cache'
          $rep.ContentLength64 = $octets.Length
          if ($ctx.Request.HttpMethod -ne 'HEAD') { $rep.OutputStream.Write($octets, 0, $octets.Length) }
          if ($nom -eq 'sw.js') { if ($null -eq $restent) { $restent = [Collections.ArrayList]@($liste) } }
          elseif ($restent) { $restent.Remove($nom) }
          $dernier = Get-Date
        } else { $rep.StatusCode = 404 }
        $rep.Close()
      } catch { try { $rep.Abort() } catch { } }
    }
    # Prêt : le navigateur a tout gardé, ou il avait déjà tout.
    if (-not $pret -and $null -ne $restent -and ((Get-Date) - $dernier).TotalSeconds -gt 3 -and ($restent.Count -eq 0 -or @($restent -notmatch $annexes).Count -eq @($liste -notmatch $annexes).Count)) {
      $pret = $true
      $s = (New-Object -ComObject WScript.Shell).CreateShortcut($raccourci)
      $s.TargetPath = $navigateur
      $s.Arguments = "--app=$adresse"
      $s.IconLocation = (Join-Path $Reserve 'icone.ico')
      $s.Description = 'Pointer les repas chauds'
      $s.Save()
      Write-Host "  C'EST PRÊT.`n" -ForegroundColor Green
      Write-Host "  1. Ferme cette fenêtre noire."
      Write-Host "  2. Ouvre toujours l'appli avec l'icône « Repas chauds » du Bureau.`n"
    }
    if (-not $pret -and ((Get-Date) - $debut).TotalSeconds -gt 90) {
      $debut = Get-Date
      Write-Host "  C'est long... Ferme l'appli et cette fenêtre, puis recommence." -ForegroundColor Yellow
    }
  }
} catch {
  Write-Host "`n  PROBLÈME : $($_.Exception.Message)`n" -ForegroundColor Yellow
  if (-not $SansOuvrir) { [void](Read-Host '  Appuie sur Entrée pour fermer') }
  exit 1
} finally { if ($serveur) { $serveur.Close() } }
