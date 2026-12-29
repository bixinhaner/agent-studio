; The "--updated" argument does not reliably reach the app when it is started again, so leave a trace the
; app can read: a silent update must stay in the background (see updatedFromConnector in electron/main.cjs).
!macro customInstall
  ${if} ${isUpdated}
    CreateDirectory "$APPDATA\Agent Studio Local Bridge\updates"
    FileOpen $0 "$APPDATA\Agent Studio Local Bridge\updates\installed-update" w
    FileWrite $0 "1"
    FileClose $0
  ${endIf}
!macroend
