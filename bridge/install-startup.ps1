# Adds the bridge to Windows startup and starts it. To undo, delete the shortcut it prints.
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Study tracker bridge.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
$s.Arguments = '"' + (Join-Path $PSScriptRoot 'start-hidden.vbs') + '"'
$s.WorkingDirectory = $PSScriptRoot
$s.Description = 'Connects Algo Bootcamp to the study tracker'
$s.Save()
Start-Process $lnk
Write-Output "Installed: $lnk"
