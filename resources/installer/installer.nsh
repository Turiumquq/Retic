; Sharp text and artwork on scaled displays (the bitmaps are drawn at 1.5x and fit to their controls).
ManifestDPIAware true

; A welcome page, so the sidebar art opens the installer and not only the finish page.
!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend

; Default UI fonts instead of the language files' 宋体 / MS Shell Dlg.
SetFont /LANG=2052 "Microsoft YaHei UI" 9
SetFont /LANG=1033 "Segoe UI" 9
