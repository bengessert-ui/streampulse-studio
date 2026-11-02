; StreamPulse Studio NSIS Custom Hooks
; Automatically terminate running instances to prevent "Error opening file for writing"
; IMPORTANT: Do NOT use /T (tree kill) because when the app spawns the installer,
; the installer is a child of StreamPulse Studio.exe and /T would kill the installer itself!

!macro customInit
  DetailPrint "Schließe vorherige StreamPulse Studio Instanzen..."
  nsExec::Exec 'taskkill /F /IM "StreamPulse Studio.exe"'
  nsExec::Exec 'taskkill /F /IM "StreamPulse-Studio-Portable.exe"'
  Sleep 1000
!macroend

!macro customUnInit
  DetailPrint "Schließe StreamPulse Studio vor Deinstallation..."
  nsExec::Exec 'taskkill /F /IM "StreamPulse Studio.exe"'
  nsExec::Exec 'taskkill /F /IM "StreamPulse-Studio-Portable.exe"'
  Sleep 1000
!macroend

; Überspringe das standardmäßige "Installationsoption wählen (Für alle / Nur für mich)" Dialogfenster:
; Installiert direkt nahtlos für den aktuellen Benutzer (per-user / AppData), ohne lästige Abfrage!
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend
