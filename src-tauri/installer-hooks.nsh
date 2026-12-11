!include nsDialogs.nsh
!include LogicLib.nsh

!define MONO_CLI_PATH_KEY "Software\com.local.mono-player\Installer"
Var MonoCliPathCheckbox
Var MonoCliPathSelected

Page custom MonoCliPathPage MonoCliPathLeave

Function MonoCliPathPage
  ${GetOptions} $CMDLINE "/P" $0
  ${IfNot} ${Errors}
    Abort
  ${EndIf}
  ${GetOptions} $CMDLINE "/UPDATE" $0
  ${IfNot} ${Errors}
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Mono CLI" "Choose whether to enable the mono-cli command in new terminals."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateCheckbox} 0 0 100% 14u "将 Mono CLI 加入当前用户 PATH"
  Pop $MonoCliPathCheckbox
  ${If} $MonoCliPathSelected == ${BST_CHECKED}
    ${NSD_Check} $MonoCliPathCheckbox
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function MonoCliPathLeave
  ${NSD_GetState} $MonoCliPathCheckbox $MonoCliPathSelected
FunctionEnd

!macro MonoCliPathFunction PREFIX ACTION
Function ${PREFIX}UpdateMonoCliPath
  !if "${ACTION}" == "remove"
    ReadRegStr $0 HKCU "${MONO_CLI_PATH_KEY}" "AddedPath"
    StrCmpS $0 $INSTDIR 0 done
  !endif

  ; Read the raw value and its type. RegGetValueW fails if NSIS cannot hold it.
  IntOp $2 ${NSIS_MAX_STRLEN} * 2
  System::Call 'advapi32::RegGetValueW(p 0x80000001, w "Environment", w "Path", i 0x10000006, *i .r1, w .r0, *i r2) i.r3'
  ${If} $3 == 2
    StrCpy $0 ""
    StrCpy $1 2
  ${ElseIf} $3 != 0
    Goto failed
  ${EndIf}

  StrLen $2 $0
  StrLen $3 $INSTDIR
  IntOp $4 $2 + 3
  ${If} $4 > ${NSIS_MAX_STRLEN}
    Goto failed
  ${EndIf}
  StrCpy $4 ";$0;"
  StrCpy $5 ";$INSTDIR;"
  IntOp $3 $3 + 2
  StrCpy $6 0
  loop:
    StrCpy $7 $4 $3 $6
    !if "${ACTION}" == "add"
      StrCmp $7 $5 done
    !else
      StrCmpS $7 $5 found
    !endif
    IntOp $6 $6 + 1
    IntCmp $6 $2 loop loop

  !if "${ACTION}" == "add"
    IntOp $7 $2 + $3
    ${If} $7 >= ${NSIS_MAX_STRLEN}
      Goto failed
    ${EndIf}
    ${If} $0 == ""
      StrCpy $0 $INSTDIR
    ${Else}
      StrCpy $0 "$0;$INSTDIR"
    ${EndIf}
    ClearErrors
    WriteRegStr HKCU "${MONO_CLI_PATH_KEY}" "AddedPath" "$INSTDIR"
    IfErrors failed
  !else
    Goto forget
    found:
      StrCpy $7 $4 $6
      IntOp $6 $6 + $3
      IntOp $6 $6 - 1
      StrCpy $4 $4 "" $6
      StrCpy $0 "$7$4" -1 1
  !endif

  ClearErrors
  ${If} $1 == 2
    WriteRegExpandStr HKCU "Environment" "Path" "$0"
  ${Else}
    WriteRegStr HKCU "Environment" "Path" "$0"
  ${EndIf}
  IfErrors writeFailed
  System::Call 'user32::SendMessageTimeoutW(p 0xffff, i 0x001a, p 0, w "Environment", i 2, i 1000, p 0)'
  !if "${ACTION}" == "remove"
    forget:
      DeleteRegValue HKCU "${MONO_CLI_PATH_KEY}" "AddedPath"
      DeleteRegKey /ifempty HKCU "${MONO_CLI_PATH_KEY}"
  !endif
  Goto done

  writeFailed:
    !if "${ACTION}" == "add"
      DeleteRegValue HKCU "${MONO_CLI_PATH_KEY}" "AddedPath"
    !endif
  failed:
    DetailPrint "Mono CLI could not update the current user's PATH."
    MessageBox MB_OK|MB_ICONEXCLAMATION "Mono CLI could not update the current user's PATH." /SD IDOK
  done:
FunctionEnd
!macroend

!insertmacro MonoCliPathFunction "" "add"
!insertmacro MonoCliPathFunction "un." "remove"

!macro NSIS_HOOK_POSTINSTALL
  ${If} $MonoCliPathSelected == ${BST_CHECKED}
    Call UpdateMonoCliPath
  ${EndIf}
!macroend

; Honor the Tauri uninstaller's explicit app-data checkbox, never an update.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    Call un.UpdateMonoCliPath
  ${EndIf}
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
  ${AndIf} ${FileExists} "$INSTDIR\data\.mono-player-v1"
    System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\data") i .r0'
    IntOp $0 $0 & 0x400
    ${If} $0 = 0
      RMDir /r "$INSTDIR\data"
      RMDir "$INSTDIR"
    ${EndIf}
  ${EndIf}
!macroend
