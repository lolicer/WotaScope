# Target only the native file dialog owned by our disposable smoke-test process.
param([int]$AppPid, [string[]]$Files)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class FixturePicker {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr param, string text);
}
'@
$elem = [System.Windows.Automation.AutomationElement]
$root = $elem::RootElement
$condition = [System.Windows.Automation.PropertyCondition]::new($elem::ProcessIdProperty, $AppPid)
$timeout = [Diagnostics.Stopwatch]::StartNew()
while ($timeout.Elapsed.TotalSeconds -lt 12) {
  $windows = @($root.FindAll([System.Windows.Automation.TreeScope]::Children, $condition))
  $windows += @(foreach ($window in $windows) {
    $window.FindAll([System.Windows.Automation.TreeScope]::Children,$condition)
  })
  foreach ($w in $windows) {
    if ($w.Current.ClassName -ne '#32770') { continue }
    $controls = $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
    $edit = $controls | Where-Object { $_.Current.ClassName -eq 'Edit' -and $_.Current.AutomationId -eq '1148' } | Select-Object -First 1
    $ok = $controls | Where-Object { $_.Current.ClassName -eq 'Button' -and $_.Current.AutomationId -eq '1' } | Select-Object -First 1
    if (!$edit -or !$ok) { continue }
    $value = ($Files | ForEach-Object { '"' + (Resolve-Path -LiteralPath $_).Path + '"' }) -join ' '
    # WM_SETTEXT, BM_CLICK for the two controls belonging to the product's own dialog.
    [void][FixturePicker]::SendMessage($edit.Current.NativeWindowHandle, 12, [IntPtr]::Zero, $value)
    [void][FixturePicker]::SendMessage($ok.Current.NativeWindowHandle, 245, [IntPtr]::Zero, $null)
    exit 0
  }
  Start-Sleep -Milliseconds 100
}
throw 'No native picker for the tested process'
