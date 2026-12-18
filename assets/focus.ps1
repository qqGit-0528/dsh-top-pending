param([string]$Target = '')

# dsh-focus: protocol handler, invoked by the "Back to DSH" toast action.
# Goal: select the DSH tab (UI Automation) and bring its window to the
# foreground. Falls back to title matching, then to opening the URL.
# $Target looks like: dsh-focus:?title=<url-encoded>&url=<url-encoded>
# Keep this file ASCII-only: PowerShell 5.1 misreads UTF-8 without BOM as ANSI.
#
# Foreground-lock note: a process launched by a toast click may not be allowed
# to steal focus; SetForegroundWindow can silently fail. The Alt-key tap
# unlocks the calling thread; SwitchToThisWindow is a second fallback.

$ErrorActionPreference = 'SilentlyContinue'

$logDir = Join-Path $env:LOCALAPPDATA 'dsh-top-pending'
$logFile = Join-Path $logDir 'focus.log'
function Write-FocusLog([string]$message) {
    try {
        if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
        $line = '[' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss.fff') + '] ' + $message
        Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
        $info = Get-Item -LiteralPath $logFile
        if ($info.Length -gt 20000) { Set-Content -LiteralPath $logFile -Value $line -Encoding UTF8 }
    } catch { }
}

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class DshFocusNative {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
}
'@

function Focus-WindowHandle([IntPtr]$handle) {
    if ($handle -eq [IntPtr]::Zero) { return $false }
    # Only restore a minimized window. SW_RESTORE on a maximized window
    # UNMAXIMIZES it (the "browser got smaller" bug), so use SW_SHOW otherwise.
    if ([DshFocusNative]::IsIconic($handle)) {
        [void][DshFocusNative]::ShowWindowAsync($handle, 9)   # SW_RESTORE
        [void][DshFocusNative]::ShowWindow($handle, 9)
    } else {
        [void][DshFocusNative]::ShowWindow($handle, 5)        # SW_SHOW
    }

    $foreground = [DshFocusNative]::GetForegroundWindow()
    $foregroundThread = [uint32]0
    [void][DshFocusNative]::GetWindowThreadProcessId($foreground, [ref]$foregroundThread)
    $currentThread = [DshFocusNative]::GetCurrentThreadId()
    $attached = $false
    if ($foregroundThread -ne 0 -and $foregroundThread -ne $currentThread) {
        $attached = [DshFocusNative]::AttachThreadInput($currentThread, $foregroundThread, $true)
    }
    $ok = [DshFocusNative]::SetForegroundWindow($handle)
    if ($attached) { [void][DshFocusNative]::AttachThreadInput($currentThread, $foregroundThread, $false) }
    Start-Sleep -Milliseconds 120
    $after = [DshFocusNative]::GetForegroundWindow()
    Write-FocusLog ('attempt1 setForeground=' + $ok + ' foreground=' + $after)

    if ($after -ne $handle) {
        # Alt tap: unlocks the calling thread's foreground permission.
        [DshFocusNative]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
        [DshFocusNative]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 60
        $ok2 = [DshFocusNative]::SetForegroundWindow($handle)
        Start-Sleep -Milliseconds 120
        $after = [DshFocusNative]::GetForegroundWindow()
        Write-FocusLog ('attempt2 setForeground=' + $ok2 + ' foreground=' + $after)
    }
    if ($after -ne $handle) {
        [DshFocusNative]::SwitchToThisWindow($handle, $true)
        Start-Sleep -Milliseconds 120
        $after = [DshFocusNative]::GetForegroundWindow()
        Write-FocusLog ('attempt3 foreground=' + $after)
    }
    # The notification center often returns focus to the previous window right
    # after the toast action runs. Re-take it a few times instead of giving up.
    $delays = @(120, 250, 450, 800)
    foreach ($delay in $delays) {
        Start-Sleep -Milliseconds $delay
        $late = [DshFocusNative]::GetForegroundWindow()
        if ($late -eq $handle) {
            Write-FocusLog ('focused (hold ' + $delay + 'ms)')
            return $true
        }
        $fgThread2 = [uint32]0
        [void][DshFocusNative]::GetWindowThreadProcessId($late, [ref]$fgThread2)
        $myThread2 = [DshFocusNative]::GetCurrentThreadId()
        $attached2 = $false
        if ($fgThread2 -ne 0 -and $fgThread2 -ne $myThread2) {
            $attached2 = [DshFocusNative]::AttachThreadInput($myThread2, $fgThread2, $true)
        }
        [void][DshFocusNative]::SetForegroundWindow($handle)
        if ($attached2) { [void][DshFocusNative]::AttachThreadInput($myThread2, $fgThread2, $false) }
        [DshFocusNative]::SwitchToThisWindow($handle, $true)
        Write-FocusLog ('retry delay=' + $delay + ' foreground=' + [DshFocusNative]::GetForegroundWindow())
    }
    Write-FocusLog 'focus-lost'
    return $false
}

$targetUrl = ''
$targetTitle = ''
foreach ($pair in ($Target -split '[?&]')) {
    if ($pair.StartsWith('url=')) {
        $targetUrl = [Uri]::UnescapeDataString($pair.Substring(4))
    } elseif ($pair.StartsWith('title=')) {
        $targetTitle = [Uri]::UnescapeDataString($pair.Substring(6))
    }
}

# Prefer the exact session title; the generic product title is a second pass
# (several tabs may contain "DeepSeek Harness").
$needleSets = @()
if ($targetTitle -ne '') { $needleSets += ,@($targetTitle) }
$needleSets += ,@('DeepSeek Harness')

# Phase 1: UI Automation tab selection. The window title only shows the ACTIVE
# tab, so title matching misses "DSH is on another tab". Tabs are enumerable
# regardless of the active one, and selecting the tab also shows it.
# Only select a tab when the toast carries the exact session title. Without it,
# picking any "DeepSeek Harness" tab would silently switch the user to a
# DIFFERENT session (that was the "not my current workspace" bug).
if ($targetTitle -ne '') {
    try {
        Add-Type -AssemblyName UIAutomationClient
        Add-Type -AssemblyName UIAutomationTypes
        $root = [System.Windows.Automation.AutomationElement]::RootElement
        $condition = New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
            [System.Windows.Automation.ControlType]::TabItem)
        $tabs = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
        $tabHandle = [IntPtr]::Zero
        foreach ($tab in $tabs) {
            $name = ''
            try { $name = $tab.Current.Name } catch { continue }
            if ($name.IndexOf($targetTitle, [StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
            $selected = $false
            try {
                $pattern = $tab.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
                $pattern.Select()
                $selected = $true
            } catch {
                Write-FocusLog ('uia select failed: ' + $_.Exception.Message)
            }
            try {
                $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
                $node = $tab
                while ($node -ne $null -and $node.Current.ControlType -ne [System.Windows.Automation.ControlType]::Window) {
                    $node = $walker.GetParent($node)
                }
                if ($node -ne $null) { $tabHandle = [IntPtr]$node.Current.NativeWindowHandle }
            } catch { }
            Write-FocusLog ('uia tab=[' + $name + '] selected=' + $selected + ' handle=' + $tabHandle)
            break
        }
        if ($tabHandle -ne [IntPtr]::Zero) {
            if (Focus-WindowHandle $tabHandle) { exit 0 }
            # Found the tab but the OS refused focus: do NOT open a duplicate page.
            Write-FocusLog 'tab focus failed; skip fallback-open'
            exit 0
        }
    } catch {
        Write-FocusLog ('uia failed: ' + $_.Exception.Message)
    }
}

# Phase 2: title match over visible top-level windows (same needle priority).
$script:dshFocusHandle = [IntPtr]::Zero
$script:dshFocusText = ''
$callback = [DshFocusNative+EnumWindowsProc]{
    param([IntPtr]$hwnd, [IntPtr]$lParam)
    if (-not [DshFocusNative]::IsWindowVisible($hwnd)) { return $true }
    $length = [DshFocusNative]::GetWindowTextLength($hwnd)
    if ($length -le 0) { return $true }
    $builder = New-Object System.Text.StringBuilder ($length + 1)
    [void][DshFocusNative]::GetWindowText($hwnd, $builder, $builder.Capacity)
    $text = $builder.ToString()
    foreach ($needleSet in $needleSets) {
        foreach ($needle in $needleSet) {
            if ($text.IndexOf($needle, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
                $script:dshFocusHandle = $hwnd
                $script:dshFocusText = $text
                return $false
            }
        }
    }
    return $true
}
[void][DshFocusNative]::EnumWindows($callback, [IntPtr]::Zero)
Write-FocusLog ('title match=' + $script:dshFocusHandle + ' title=[' + $script:dshFocusText + ']')
if ($script:dshFocusHandle -ne [IntPtr]::Zero) {
    if (Focus-WindowHandle $script:dshFocusHandle) { exit 0 }
    Write-FocusLog 'window focus failed; skip fallback-open'
    exit 0
}

# Phase 3: no DSH window/tab found (or activation kept failing): open the page.
# The host passes an authenticated URL when it has one.
if ($targetUrl -ne '') {
    Write-FocusLog ('fallback-open ' + $targetUrl)
    Start-Process $targetUrl
} else {
    Write-FocusLog 'fallback-open default'
    Start-Process 'http://127.0.0.1:3080/'
}
