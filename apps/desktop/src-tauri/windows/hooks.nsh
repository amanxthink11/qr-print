; PrintMonk Desk installer hooks (Tauri NSIS).
;
; Up to v0.2.x the app was installed as "QR Print Desk" by "QR Print contributors".
; Tauri keys the install folder, the Add/Remove Programs entry and shortcuts on
; productName + publisher, so without this hook PrintMonk Desk would be
; installed NEXT TO the old app.
;
; The identifier (org.qrprint.desk) is unchanged, so both versions share the
; same app data folder (%LOCALAPPDATA%\org.qrprint.desk): sign-in and settings
; carry over. The old uninstaller is run silently WITHOUT /DELETEAPPDATA, which
; keeps that data (see Tauri's installer.nsi: app data is deleted only when that
; option or checkbox is set).

!define LEGACY_PRODUCTNAME "QR Print Desk"
!define LEGACY_MANUPRODUCTKEY "Software\QR Print contributors\QR Print Desk"
!define LEGACY_UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\QR Print Desk"

!macro NSIS_HOOK_PREINSTALL
  Push $R0
  Push $R1
  ; Install folder of the old app (written by its installer, unquoted).
  ReadRegStr $R0 HKCU "${LEGACY_MANUPRODUCTKEY}" ""
  ReadRegStr $R1 HKCU "${LEGACY_UNINSTKEY}" "UninstallString"
  ${If} $R1 != ""
  ${AndIf} $R0 != ""
  ${AndIf} ${FileExists} "$R0\uninstall.exe"
    DetailPrint "Removing ${LEGACY_PRODUCTNAME} (your sign-in and settings are kept)..."
    ; _?= runs the uninstaller in place so ExecWait really waits for it.
    ExecWait '"$R0\uninstall.exe" /S _?=$R0'
    Delete "$R0\uninstall.exe"
    RMDir "$R0"
  ${EndIf}
  ; The old uninstaller keeps its install-location key (it only removes it
  ; together with app data). Remove that leftover; app data is untouched.
  ${If} $R0 != ""
  ${AndIfNot} ${FileExists} "$R0\uninstall.exe"
    DeleteRegKey HKCU "${LEGACY_MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "Software\QR Print contributors"
  ${EndIf}
  Pop $R1
  Pop $R0
!macroend
