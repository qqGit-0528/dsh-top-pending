' dsh-focus: no-console launcher for focus.ps1 (invoked by the dsh-focus:
' protocol). wscript.exe has no console window, and WshShell.Run with window
' style 0 hides the PowerShell host, so no black box flashes on click.
' Arguments: 0 = focus.ps1 path, 1 = target URI (dsh-focus:?url=...)

Dim shell, scriptPath, target, command
scriptPath = WScript.Arguments(0)
target = ""
If WScript.Arguments.Count > 1 Then target = WScript.Arguments(1)

command = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & scriptPath & """ """ & target & """"
Set shell = CreateObject("WScript.Shell")
shell.Run command, 0, False
