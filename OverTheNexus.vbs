' OverTheNexus - the game's entry point.
'
' Double-click this (or the OverTheNexus shortcut it creates on first run).
' It starts the game server without a browser or a console window, waits for it
' to say which port it is on, then opens the game in its own window using Edge
' app mode: no address bar, no tabs, no browser chrome.
'
' If Edge is genuinely not installed, it falls back to the default browser and
' writes why to OverTheNexus.log. It never shows an error instead of starting.

Option Explicit
Dim fso, sh, base, exePath, decksExe, logPath, port, i, up, url, edge, logSize

Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

base = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = base & "\OverTheNexus-core.exe"
logPath = base & "\OverTheNexus.log"

If Not fso.FileExists(exePath) Then
  MsgBox "OverTheNexus-core.exe is missing from " & base & "." & vbCrLf & _
         "Unzip the whole package again, keeping every file together.", 16, "OverTheNexus"
  WScript.Quit 1
End If

sh.CurrentDirectory = base
MakeShortcut base

' Remember where the log currently ends, so we only read this run's lines.
logSize = 0
If fso.FileExists(logPath) Then logSize = fso.GetFile(logPath).Size

' Start the server: no browser, no console window.
sh.Run """" & exePath & """ --no-browser --port 8787", 0, False

' The deck editor saves through a second small server of ours: the game's own
' server is a compiled binary with a fixed route table, so the route that writes
' app\decks\<name>.ydk lives here. Without it the editor still works and exports
' the file instead, so a missing one is a log line, not a failed start.
decksExe = base & "\OverTheNexus-decks.exe"
If fso.FileExists(decksExe) Then
  sh.Run """" & decksExe & """ --port 8788 --dir """ & base & "\app\decks"" --idle 3h", 0, False
Else
  Log logPath, "deck writer: OverTheNexus-decks.exe is missing; the deck editor will export files instead"
End If

' The exe logs the port it bound to. Read it rather than assuming one.
port = 0
For i = 1 To 60
  WScript.Sleep 250
  port = PortFromLog(logPath, logSize)
  If port > 0 Then Exit For
Next
If port = 0 Then port = 8787

' The page we will open, spelled out: a port always, and the page file itself so
' nothing depends on how the server redirects "/".
url = "http://127.0.0.1:" & CStr(port) & "/map.html"

up = False
For i = 1 To 60
  If UrlAnswers(url) Then
    up = True
    Exit For
  End If
  WScript.Sleep 250
Next

If Not up Then
  Log logPath, "window: no answer on port " & port & "; starting the game the plain way (default browser)"
  sh.Run """" & exePath & """", 1, False
  WScript.Quit 0
End If

edge = EdgePath()

If edge <> "" Then
  On Error Resume Next
  Log logPath, "window: opening " & url & " in Edge app mode"
  sh.Run """" & edge & """ --app=""" & url & """ --window-size=1280,800", 1, False
  If Err.Number <> 0 Then
    Log logPath, "window: Edge would not open a window (" & Err.Description & "); using the default browser"
    sh.Run url, 1, False
  End If
  On Error GoTo 0
Else
  Log logPath, "window: Microsoft Edge was not found on this machine; using the default browser"
  sh.Run url, 1, False
End If

' ── helpers ──────────────────────────────────────────────────

' The port the server says it bound, from the lines this run wrote.
Function PortFromLog(p, fromByte)
  Dim f, txt, re, m
  PortFromLog = 0
  If Not fso.FileExists(p) Then Exit Function
  On Error Resume Next
  Set f = fso.OpenTextFile(p, 1, False)
  If Err.Number <> 0 Then Err.Clear : Exit Function
  If fromByte > 0 Then f.Skip fromByte
  txt = f.ReadAll
  f.Close
  Err.Clear
  Set re = New RegExp
  re.Pattern = "port[ =:](\d+)"
  re.IgnoreCase = True
  re.Global = True
  For Each m In re.Execute(txt)
    PortFromLog = CLng(m.SubMatches(0))
  Next
  Err.Clear
  On Error GoTo 0
End Function

Function UrlAnswers(u)
  Dim http
  UrlAnswers = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.XMLHTTP")
  http.Open "GET", u, False
  http.Send
  If Err.Number = 0 Then
    If http.Status = 200 Then UrlAnswers = True
  End If
  Err.Clear
  On Error GoTo 0
End Function

' Edge, found the way Windows itself records it, then in its known folders.
Function EdgePath()
  Dim keys, k, v, list, c
  EdgePath = ""
  keys = Array( _
    "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe\", _
    "HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe\", _
    "HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe\")
  For Each k In keys
    On Error Resume Next
    v = sh.RegRead(k)
    If Err.Number = 0 Then
      If Len(v) > 0 Then
        v = Replace(v, """", "")
        If fso.FileExists(v) Then
          EdgePath = v
          Err.Clear
          On Error GoTo 0
          Exit Function
        End If
      End If
    End If
    Err.Clear
    On Error GoTo 0
  Next
  list = Array( _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe", _
    sh.ExpandEnvironmentStrings("%LocalAppData%") & "\Microsoft\Edge\Application\msedge.exe")
  For Each c In list
    If fso.FileExists(c) Then
      EdgePath = c
      Exit Function
    End If
  Next
End Function

' A proper Windows shortcut with the game's icon, made once by Windows itself.
Sub MakeShortcut(b)
  Dim lnk, icon, s
  lnk = b & "\OverTheNexus.lnk"
  icon = b & "\OverTheNexus.ico"
  If fso.FileExists(lnk) Then Exit Sub
  If Not fso.FileExists(icon) Then Exit Sub
  On Error Resume Next
  Set s = sh.CreateShortcut(lnk)
  s.TargetPath = sh.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe"
  s.Arguments = """" & b & "\OverTheNexus.vbs"""
  s.WorkingDirectory = b
  s.IconLocation = icon & ",0"
  s.Description = "Yu-Gi-Oh! 5D's - Over the Nexus"
  s.WindowStyle = 1
  s.Save
  Err.Clear
  On Error GoTo 0
End Sub

Sub Log(p, line)
  Dim f
  On Error Resume Next
  Set f = fso.OpenTextFile(p, 8, True)
  If Err.Number = 0 Then
    f.WriteLine Now & "  " & line
    f.Close
  End If
  Err.Clear
  On Error GoTo 0
End Sub
