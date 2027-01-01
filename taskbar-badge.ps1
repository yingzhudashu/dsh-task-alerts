param(
  [Parameter(Mandatory = $true)][string]$BadgeFile,
  [Parameter(Mandatory = $true)][int]$ParentPid,
  [string]$LogFile
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Drawing

$code = @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;

public static class DshTaskbarBadge {
    [ComImport]
    [Guid("ea1afb91-9e28-4b86-90e9-9e9f8a5eefaf")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ITaskbarList3 {
        void HrInit();
        void AddTab(IntPtr hwnd);
        void DeleteTab(IntPtr hwnd);
        void ActivateTab(IntPtr hwnd);
        void SetActiveAlt(IntPtr hwnd);
        void MarkFullscreenWindow(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)] bool fFullscreen);
        void SetProgressValue(IntPtr hwnd, ulong ullCompleted, ulong ullTotal);
        void SetProgressState(IntPtr hwnd, int tbpFlags);
        void RegisterTab(IntPtr hwndTab, IntPtr hwndMDI);
        void UnregisterTab(IntPtr hwndTab);
        void SetTabOrder(IntPtr hwndTab, IntPtr hwndInsertBefore);
        void SetTabActive(IntPtr hwndTab, IntPtr hwndInsertBefore, uint dwReserved);
        void ThumbBarAddButtons(IntPtr hwnd, uint cButtons, IntPtr pButton);
        void ThumbBarUpdateButtons(IntPtr hwnd, uint cButtons, IntPtr pButton);
        void ThumbBarSetImageList(IntPtr hwnd, IntPtr himl);
        void SetOverlayIcon(IntPtr hwnd, IntPtr hIcon, [MarshalAs(UnmanagedType.LPWStr)] string pszDescription);
        void SetThumbnailTooltip(IntPtr hwnd, [MarshalAs(UnmanagedType.LPWStr)] string pszTip);
        void SetThumbnailClip(IntPtr hwnd, IntPtr prcClip);
    }

    [ComImport]
    [Guid("56FDF344-FD6D-11d0-958A-006097C9A090")]
    [ClassInterface(ClassInterfaceType.None)]
    private class TaskbarList { }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool DestroyIcon(IntPtr hIcon);

    [DllImport("user32.dll")]
    public static extern bool IsWindow(IntPtr hWnd);

    public static void SetOverlay(IntPtr hwnd, IntPtr hIcon, string description) {
        var list = (ITaskbarList3)new TaskbarList();
        list.HrInit();
        list.SetOverlayIcon(hwnd, hIcon, description);
        Marshal.ReleaseComObject(list);
    }

    public static IntPtr CreateBadgeIcon(int count) {
        int size = 32;
        using (var bitmap = new Bitmap(size, size)) {
            using (var g = Graphics.FromImage(bitmap)) {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                g.Clear(Color.Transparent);
                using (var fill = new SolidBrush(Color.FromArgb(249, 115, 22))) {
                    g.FillEllipse(fill, 1, 1, size - 2, size - 2);
                }
                using (var outline = new Pen(Color.FromArgb(235, 255, 255, 255), 2)) {
                    g.DrawEllipse(outline, 2, 2, size - 4, size - 4);
                }
                string text = count > 99 ? "99+" : count.ToString();
                float fontSize = text.Length == 1 ? 21f : text.Length == 2 ? 15f : 10.5f;
                using (var font = new Font("Segoe UI", fontSize, FontStyle.Bold, GraphicsUnit.Pixel)) {
                    using (var format = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center }) {
                        using (var shadow = new SolidBrush(Color.FromArgb(130, 0, 0, 0))) {
                            g.DrawString(text, font, shadow, new RectangleF(0, 1.5f, size, size), format);
                        }
                        g.DrawString(text, font, Brushes.White, new RectangleF(0, 0, size, size), format);
                    }
                }
            }
            return bitmap.GetHicon();
        }
    }

    public static void DestroyBadgeIcon(IntPtr hIcon) {
        if (hIcon != IntPtr.Zero) DestroyIcon(hIcon);
    }
}
'@

Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing

function Write-BadgeLog {
  param([string]$Message)
  if (-not $LogFile) { return }
  try {
    $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
    [System.IO.File]::AppendAllText($LogFile, $line + "`r`n", [System.Text.Encoding]::UTF8)
  } catch {
    # Logging must never break the badge.
  }
}

function Find-DshWindow {
  try {
    $processes = @(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue |
      Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero })
    if ($processes.Count -eq 0) { return [IntPtr]::Zero }
    $preferred = $processes | Where-Object { $_.MainWindowTitle -like '*DeepSeek Harness*' } | Select-Object -First 1
    if (-not $preferred) { $preferred = $processes | Select-Object -First 1 }
    return $preferred.MainWindowHandle
  } catch {
    return [IntPtr]::Zero
  }
}

$hwnd = Find-DshWindow
$icon = [IntPtr]::Zero
$lastCount = 0
$lastHwnd = [IntPtr]::Zero
$lastParentCheck = [DateTime]::MinValue
$lastMissingCount = -1
Write-BadgeLog "START pid=$PID parent=$ParentPid hwnd=$hwnd"

try {
  if ($hwnd -ne [IntPtr]::Zero -and [DshTaskbarBadge]::IsWindow($hwnd)) {
    try {
      [DshTaskbarBadge]::SetOverlay($hwnd, [IntPtr]::Zero, '')
    } catch {
      Write-BadgeLog "INITIAL_CLEAR_ERROR $($_.Exception.Message)"
    }
  }

  while ($true) {
    $now = Get-Date
    if (($now - $lastParentCheck).TotalMilliseconds -ge 1000) {
      $lastParentCheck = $now
      $parent = Get-Process -Id $ParentPid -ErrorAction SilentlyContinue
      if (-not $parent) {
        Write-BadgeLog 'PARENT_GONE'
        break
      }
    }

    $state = $null
    try {
      if (Test-Path -LiteralPath $BadgeFile) {
        $raw = Get-Content -LiteralPath $BadgeFile -Raw -Encoding UTF8 -ErrorAction Stop
        if ($raw -and $raw.Trim() -ne '') {
          $state = $raw | ConvertFrom-Json
        }
      }
    } catch {
      Write-BadgeLog "STATE_READ_ERROR $($_.Exception.Message)"
      $state = $null
    }

    if ($state -and $state.stop -eq $true) {
      Write-BadgeLog 'STOP'
      break
    }

    $count = 0
    $description = ''
    if ($state) {
      try {
        $candidate = [int]$state.count
        if ($candidate -ge 0) { $count = $candidate }
      } catch {
        $count = 0
      }
      if ($state.description -is [string]) { $description = $state.description }
    }

    if ($count -gt 0) {
      if ($hwnd -eq [IntPtr]::Zero -or -not [DshTaskbarBadge]::IsWindow($hwnd)) {
        $hwnd = Find-DshWindow
      }
      if ($hwnd -eq [IntPtr]::Zero) {
        if ($lastMissingCount -ne $count) {
          Write-BadgeLog "WINDOW_NOT_FOUND count=$count"
          $lastMissingCount = $count
        }
      } else {
        $lastMissingCount = -1
        if ($count -ne $lastCount -or $hwnd -ne $lastHwnd) {
          $newIcon = [DshTaskbarBadge]::CreateBadgeIcon($count)
          $label = if ($description) { $description } else { "$count tasks need attention" }
          try {
            [DshTaskbarBadge]::SetOverlay($hwnd, $newIcon, $label)
            if ($icon -ne [IntPtr]::Zero) { [DshTaskbarBadge]::DestroyBadgeIcon($icon) }
            $icon = $newIcon
            $lastCount = $count
            $lastHwnd = $hwnd
            Write-BadgeLog "OVERLAY_SET count=$count hwnd=$hwnd"
          } catch {
            [DshTaskbarBadge]::DestroyBadgeIcon($newIcon)
            Write-BadgeLog "OVERLAY_ERROR count=$count $($_.Exception.Message)"
          }
        }
      }
    } else {
      if ($lastCount -ne 0 -or $icon -ne [IntPtr]::Zero) {
        if ($hwnd -ne [IntPtr]::Zero -and [DshTaskbarBadge]::IsWindow($hwnd)) {
          try {
            [DshTaskbarBadge]::SetOverlay($hwnd, [IntPtr]::Zero, '')
          } catch {
            Write-BadgeLog "CLEAR_ERROR $($_.Exception.Message)"
          }
        }
        if ($icon -ne [IntPtr]::Zero) {
          [DshTaskbarBadge]::DestroyBadgeIcon($icon)
          $icon = [IntPtr]::Zero
        }
        $lastCount = 0
        $lastHwnd = [IntPtr]::Zero
        Write-BadgeLog 'OVERLAY_CLEARED'
      }
    }

    Start-Sleep -Milliseconds 250
  }
} finally {
  if ($hwnd -ne [IntPtr]::Zero -and [DshTaskbarBadge]::IsWindow($hwnd)) {
    try {
      [DshTaskbarBadge]::SetOverlay($hwnd, [IntPtr]::Zero, '')
    } catch {
      Write-BadgeLog "FINAL_CLEAR_ERROR $($_.Exception.Message)"
    }
  }
  if ($icon -ne [IntPtr]::Zero) {
    [DshTaskbarBadge]::DestroyBadgeIcon($icon)
    $icon = [IntPtr]::Zero
  }
  Write-BadgeLog 'EXIT'
}
