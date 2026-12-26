Unicode true
!ifndef RUNTIME
  !error "Specify /DRUNTIME=<absolute path to prepared Electron directory>"
!endif
!ifndef OUTPUT
  !error "Specify /DOUTPUT=<absolute installer path>"
!endif
Name "ModHarbor 0.1.92"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\ModHarbor\Portable-0.1.92"
RequestExecutionLevel user
SetCompressor zlib
ShowInstDetails show
AutoCloseWindow true
Section "ModHarbor" Main
  SetOutPath "$INSTDIR"
  File /r /x debug.log /x app.asar "${RUNTIME}\*.*"
  SetOutPath "$INSTDIR\resources"
  File "..\build\app.asar"
  SetOutPath "$INSTDIR"
  Exec '"$INSTDIR\ModHarbor.exe"'
SectionEnd
