# 测量 XMind Lite 各场景的内存占用
$exe = 'D:\xmind\dist\XMind Lite\XMind Lite.exe'
$file = 'D:\xmind\test\out\second.xmind'
$t2 = 'D:\xmind\test\out\tab2.xmind'
$t3 = 'D:\xmind\test\out\tab3.xmind'
$t4 = 'D:\xmind\test\out\tab4.xmind'
$t5 = 'D:\xmind\test\out\tab5.xmind'

function Measure-App {
    param([string]$Label, [string[]]$ExtraArgs)

    Get-Process -Name 'XMind Lite' -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Milliseconds 800

    $all = @()
    if ($ExtraArgs) { $all += $ExtraArgs }
    Start-Process -FilePath $exe -ArgumentList $all
    Start-Sleep -Seconds 11

    $ps = Get-Process -Name 'XMind Lite' -ErrorAction SilentlyContinue
    $ws = 0
    $priv = 0
    foreach ($p in $ps) {
        $ws += $p.WorkingSet64 / 1MB
        $priv += $p.PrivateMemorySize64 / 1MB
    }
    '{0,-30} procs {1}  workingSet {2,7} MB  private {3,7} MB' -f $Label, $ps.Count, [math]::Round($ws, 1), [math]::Round($priv, 1)

    Get-Process -Name 'XMind Lite' -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Milliseconds 800
}

Measure-App '1 tab  (91 topics)' @($file)
Measure-App '4 tabs (91 topics x4)' @($t2, $t3, $t4, $t5)
