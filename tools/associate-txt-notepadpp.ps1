# 把 .txt 的默认打开方式设为 Notepad++（只写 HKCU，不需要管理员权限）
#   设置： powershell -ExecutionPolicy Bypass -File tools\associate-txt-notepadpp.ps1
#   取消： powershell -ExecutionPolicy Bypass -File tools\associate-txt-notepadpp.ps1 -Remove
param(
    [switch]$Remove,
    [string]$NotepadPlusPlus = 'C:\Program Files\Notepad++\notepad++.exe'
)

$ErrorActionPreference = 'Stop'

$progId     = 'Notepad++.txt'
$extKey     = 'HKCU:\Software\Classes\.txt'
$progIdKey  = 'HKCU:\Software\Classes\Notepad++.txt'
$appKey     = 'HKCU:\Software\Classes\Applications\notepad++.exe'
$fileExts   = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.txt'
$userChoice = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.txt\UserChoice'
$extSubKey  = 'Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.txt'

# Windows 11 里 UserChoice 优先级最高，必须清掉旧的，否则还是原来的程序
function Remove-UserChoice {
    if (-not (Test-Path $userChoice)) { return $true }
    $old = (Get-ItemProperty -Path $userChoice -ErrorAction SilentlyContinue).ProgId
    try {
        Remove-Item -LiteralPath $userChoice -Recurse -Force -ErrorAction Stop
        Write-Host ("已清除旧的默认程序设置（原为 " + $old + "）") -ForegroundColor DarkGray
        return $true
    } catch {
        # UserChoice 带防篡改 ACL：接管所有权 -> 重写 DACL -> 删除
        try {
            $me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
            $account = New-Object System.Security.Principal.NTAccount($me)
            $full = New-Object System.Security.AccessControl.RegistryAccessRule(
                $account, 'FullControl', 'ContainerInherit', 'None', 'Allow')

            $parent = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($extSubKey, $true)
            $parentAcl = $parent.GetAccessControl('Access, Owner')
            $parentAcl.SetOwner($account)
            $parent.SetAccessControl($parentAcl)
            $parentAcl = $parent.GetAccessControl('Access')
            $parentAcl.AddAccessRule($full)
            $parent.SetAccessControl($parentAcl)

            $uc = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey(
                $extSubKey + '\UserChoice',
                [Microsoft.Win32.RegistryKeyPermissionCheck]::ReadWriteSubTree,
                [System.Security.AccessControl.RegistryRights]::TakeOwnership)
            $ucAcl = $uc.GetAccessControl('Access, Owner')
            $ucAcl.SetOwner($account)
            $uc.SetAccessControl($ucAcl)
            $ucAcl = $uc.GetAccessControl('Access')
            foreach ($rule in @($ucAcl.Access | Where-Object { $_.AccessControlType -eq 'Deny' })) {
                $ucAcl.RemoveAccessRule($rule) | Out-Null
            }
            $ucAcl.AddAccessRule($full)
            $uc.SetAccessControl($ucAcl)
            $uc.Close()

            $parent.DeleteSubKeyTree('UserChoice', $false)
            $parent.Close()
            Write-Host ("已接管并清除旧的默认程序设置（原为 " + $old + "）") -ForegroundColor DarkGray
            return $true
        } catch {
            Write-Warning ("无法自动清除 UserChoice：" + $_.Exception.Message)
            Write-Host "请手动切换一次：右键任意 .txt -> 打开方式 -> 选择其他应用 -> Notepad++ -> 勾选“始终使用”" -ForegroundColor Yellow
            return $false
        }
    }
}

function Update-ShellCache {
    try {
        Add-Type -Namespace Win32 -Name ShellNotifyTxt -MemberDefinition @'
[DllImport("shell32.dll")] public static extern void SHChangeNotify(int eventId, int flags, IntPtr item1, IntPtr item2);
'@ -ErrorAction Stop | Out-Null
        [Win32.ShellNotifyTxt]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
    } catch { }
}

if ($Remove) {
    foreach ($k in @($progIdKey, $appKey)) {
        if (Test-Path $k) { Remove-Item -LiteralPath $k -Recurse -Force -ErrorAction SilentlyContinue }
    }
    if (Test-Path $extKey) {
        Set-ItemProperty -Path $extKey -Name '(default)' -Value '' -ErrorAction SilentlyContinue
    }
    Remove-UserChoice | Out-Null
    Update-ShellCache
    Write-Host "已取消 .txt 与 Notepad++ 的关联。" -ForegroundColor Yellow
    exit 0
}

if (-not (Test-Path -LiteralPath $NotepadPlusPlus)) {
    Write-Error ("找不到 Notepad++：" + $NotepadPlusPlus)
    exit 1
}
$npp = (Resolve-Path -LiteralPath $NotepadPlusPlus).Path

# 1) ProgID：名称 / 图标 / 打开命令
New-Item -Path $progIdKey -Force | Out-Null
Set-ItemProperty -Path $progIdKey -Name '(default)' -Value '文本文档 (Notepad++)'
New-Item -Path ($progIdKey + '\DefaultIcon') -Force | Out-Null
Set-ItemProperty -Path ($progIdKey + '\DefaultIcon') -Name '(default)' -Value ($npp + ',0')
New-Item -Path ($progIdKey + '\shell\open\command') -Force | Out-Null
Set-ItemProperty -Path ($progIdKey + '\shell\open\command') -Name '(default)' -Value ('"' + $npp + '" "%1"')

# 2) 扩展名 -> ProgID，并登记到 OpenWithProgids / OpenWithList
New-Item -Path $extKey -Force | Out-Null
Set-ItemProperty -Path $extKey -Name '(default)' -Value $progId
New-Item -Path ($extKey + '\OpenWithProgids') -Force | Out-Null
New-ItemProperty -Path ($extKey + '\OpenWithProgids') -Name $progId -PropertyType None -Value ([byte[]]@()) -Force | Out-Null

New-Item -Path ($fileExts + '\OpenWithProgids') -Force | Out-Null
New-ItemProperty -Path ($fileExts + '\OpenWithProgids') -Name $progId -PropertyType None -Value ([byte[]]@()) -Force | Out-Null
New-Item -Path ($fileExts + '\OpenWithList') -Force | Out-Null
Set-ItemProperty -Path ($fileExts + '\OpenWithList') -Name 'a' -Value 'notepad++.exe' -ErrorAction SilentlyContinue

# 3) 让「打开方式」列表里出现 Notepad++
New-Item -Path $appKey -Force | Out-Null
Set-ItemProperty -Path $appKey -Name 'FriendlyAppName' -Value 'Notepad++'
New-Item -Path ($appKey + '\SupportedTypes') -Force | Out-Null
New-ItemProperty -Path ($appKey + '\SupportedTypes') -Name '.txt' -PropertyType String -Value '' -Force | Out-Null
New-Item -Path ($appKey + '\shell\open\command') -Force | Out-Null
Set-ItemProperty -Path ($appKey + '\shell\open\command') -Name '(default)' -Value ('"' + $npp + '" "%1"')

# 4) 清掉旧的 UserChoice，让 HKCU\Software\Classes\.txt 生效
$cleared = Remove-UserChoice
Update-ShellCache

Write-Host ""
if ($cleared) {
    Write-Host "完成：.txt 默认使用 Notepad++ 打开" -ForegroundColor Green
} else {
    Write-Host "已写入注册表，但系统仍保留旧的默认应用记录，需要手动确认一次。" -ForegroundColor Yellow
}
Write-Host ("  程序：" + $npp)
Write-Host ("  ProgID：" + $progId)
