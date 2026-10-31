; StreamPulse Studio NSIS Custom Hooks
; Automatically terminate running instances to prevent "Error opening file for writing"

!macro customInit
  DetailPrint "Schließe vorherige StreamPulse Studio Instanzen..."
  nsExec::Exec 'taskkill /F /IM "StreamPulse Studio.exe" /T'
  nsExec::Exec 'taskkill /F /IM "StreamPulse-Studio-Portable.exe" /T'
  Sleep 600
!macroend

!macro customUnInit
  DetailPrint "Schließe StreamPulse Studio vor Deinstallation..."
  nsExec::Exec 'taskkill /F /IM "StreamPulse Studio.exe" /T'
  nsExec::Exec 'taskkill /F /IM "StreamPulse-Studio-Portable.exe" /T'
  Sleep 600
!macroend
