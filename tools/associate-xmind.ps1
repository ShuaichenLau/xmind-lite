# 把 .xmind 关联到 XMind Lite（只写 HKCU，不需要管理员权限）
#   关联：  powershell -ExecutionPolicy Bypass -File tools\associate-xmind.ps1
#   取消：  powershell -ExecutionPolicy Bypass -File tools\associate-xmind.ps1 -Remove
param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$ext      = 'HKCU:\Software\Classes\.xmind'
$progId   = 'HKCU:\Software\Classes\XMindLite.xmind'
$appEntry = 'HKCU:\Software\Classes\Applications\XMind Lite.exe'
$userChoice = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.xmind\UserChoice'

$exePath = Join-Path $PSScriptRoot '..\dist\XMind Lite\XMind Lite.exe'
$resolved = Resolve-Path -LiteralPath $exePath -ErrorAction SilentlyContinue
$exe = if ($resolved) { $resolved.Path } else { $null }

if ($Remove) {
    foreach ($k in @($ext, $progId, $appEntry)) {
        if (Test-Path $k) { Remove-Item -LiteralPath $k -Recurse -Force -ErrorAction SilentlyContinue }
    }
    Write-Host "已移除 .xmind 与 XMind Lite 的关联（文件类型设置保持原样）。" -ForegroundColor Yellow
    exit 0
}

if (-not $exe) {
    Write-Error "没找到 XMind Lite.exe，请先执行 npm run build:exe"
    exit 1
}

# 1) 扩展名 -> ProgID
New-Item -Path $ext -Force | Out-Null
Set-ItemProperty -Path $ext -Value 'XMindLite.xmind' -Name '(default)'
New-Item -Path "$ext\OpenWithProgids" -Force | Out-Null
New-ItemProperty -Path "$ext\OpenWithProgids" -Name 'XMindLite.xmind' -PropertyType None -Value ([byte[]]@()) -Force | Out-Null

# 2) ProgID：名称 / 图标 / 打开命令
New-Item -Path $progId -Force | Out-Null
Set-ItemProperty -Path $progId -Value 'XMind Lite 思维导图' -Name '(default)'
New-Item -Path "$progId\DefaultIcon" -Force | Out-Null
Set-ItemProperty -Path "$progId\DefaultIcon" -Value "$exe,0" -Name '(default)'
New-Item -Path "$progId\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "$progId\shell\open\command" -Value "`"$exe`" `"%1`"" -Name '(default)'

# 3) 让“打开方式”列表里出现该应用
New-Item -Path $appEntry -Force | Out-Null
Set-ItemProperty -Path $appEntry -Value 'XMind Lite' -Name 'FriendlyAppName'
New-Item -Path "$appEntry\SupportedTypes" -Force | Out-Null
New-ItemProperty -Path "$appEntry\SupportedTypes" -Name '.xmind' -PropertyType String -Value '' -Force | Out-Null
New-Item -Path "$appEntry\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "$appEntry\shell\open\command" -Value "`"$exe`" `"%1`"" -Name '(default)'

# 4) 通知资源管理器刷新图标/关联缓存
$sig = @'
[DllImport("shell32.dll")] public static extern void SHChangeNotify(int eventId, int flags, IntPtr item1, IntPtr item2);
'@
try {
    Add-Type -Namespace Win32 -Name ShellNotify -MemberDefinition $sig -ErrorAction Stop | Out-Null
    [Win32.ShellNotify]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
} catch { }

$launches = $true
if (Test-Path $userChoice) {
    $current = (Get-ItemProperty -Path $userChoice -ErrorAction SilentlyContinue).ProgId
    if ($current -and $current -ne 'XMindLite.xmind') {
        $launches = $false
        Write-Host ""
        Write-Host "注意：系统里已经为 .xmind 指定了默认应用（$current），Windows 会优先使用它。" -ForegroundColor Yellow
        Write-Host "如需改成 XMind Lite：右键任意 .xmind → 打开方式 → 选择其他应用 → 选 “XMind Lite” → 勾选“始终使用”。" -ForegroundColor Yellow
    } else {
        # 已有指向本应用的 UserChoice，保持不动
        $launches = $true
    }
}

if ($launches) {
    Write-Host "已关联：双击 .xmind 将用 XMind Lite 打开" -ForegroundColor Green
    Write-Host "  应用：$exe"
    Write-Host "  图标：已使用应用图标（1 号资源）"
}
