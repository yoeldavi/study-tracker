' Starts the study tracker bridge with no window. Used by the Windows startup shortcut.
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run "node """ & folder & "\bridge.mjs""", 0, False
