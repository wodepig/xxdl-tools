<#
.SYNOPSIS
    Windows 上 Vite / electron-vite 写 node_modules\.vite\deps_temp_* 报
    "Access is denied"（EPERM/EPERM: operation not permitted）时的体检与修复脚本。

.NOTICE
    ⚠️ 2026-12-08 更正：本项目实际踩到的 `Failed to write to output file ...: Access is denied`
    真因是 **node_modules 里的 esbuild.exe 带 Low 完整性级别标签**，不是目录权限。
    先跑 `pnpm fix:integrity`（详见 docs/memory/10_2026-12-08.md），不行再来用这个脚本；
    本脚本剩下的价值是体检：卷文件系统、只读属性、ACL、占用进程、Defender 设置、同步盘。
    `-Reinstall`（删 node_modules 重装）已基本无用，重装只会把 pnpm store 里的同一个文件再链回来。

.DESCRIPTION
    按顺序做四件事：
      1) 体检：卷文件系统、.vite 只读属性、ACL、占用进程、Defender 受控文件夹访问
      2) 结束占用本项目的 node / electron / vite 进程
      3) 清掉只读属性 + 重置 ACL（takeown + icacls reset + 授予当前用户完全控制）
      4) 删除失效的 .vite 缓存目录（含残留 deps_temp_*）
    可选 -Reinstall 会删掉整个 node_modules 并重新 pnpm install。

.PARAMETER ProjectPath
    项目根目录，默认为本脚本所在目录的上一级。

.PARAMETER Reinstall
    连同 node_modules 一起删除并重新安装依赖。

.PARAMETER DryRun
    只体检不修改。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\fix-vite-cache.ps1
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\fix-vite-cache.ps1 -Reinstall
#>
[CmdletBinding()]
param(
    [string]$ProjectPath = (Split-Path -Parent $PSScriptRoot),
    [switch]$Reinstall,
    [switch]$DryRun,
    [switch]$Probe
)

$ErrorActionPreference = 'Continue'

function Write-Step([string]$text) { Write-Host "`n=== $text ===" -ForegroundColor Cyan }
function Write-Ok([string]$text) { Write-Host "  [OK] $text" -ForegroundColor Green }
function Write-Warn2([string]$text) { Write-Host "  [!!] $text" -ForegroundColor Yellow }
function Write-Info([string]$text) { Write-Host "  [--] $text" -ForegroundColor Gray }

# ---------- 0. 校验项目路径 ----------
try {
    $ProjectPath = (Resolve-Path -LiteralPath $ProjectPath).Path.TrimEnd('\')
} catch {
    Write-Host "项目路径不存在: $ProjectPath" -ForegroundColor Red
    exit 1
}
if (-not (Test-Path -LiteralPath (Join-Path $ProjectPath 'package.json'))) {
    Write-Host "不是项目根目录（找不到 package.json）: $ProjectPath" -ForegroundColor Red
    exit 1
}

$nodeModules = Join-Path $ProjectPath 'node_modules'
$viteCache = Join-Path $nodeModules '.vite'

Write-Host "项目根目录 : $ProjectPath"
Write-Host "Vite 缓存  : $viteCache"
if ($DryRun) { Write-Warn2 'DryRun 模式：只体检，不做任何修改' }

# ---------- 1. 体检 ----------
Write-Step '1/4 体检'

# 1.1 卷文件系统（exFAT/FAT32 不支持 ACL，icacls 修不了）
$driveLetter = (Split-Path -Qualifier $ProjectPath).TrimEnd(':')
$vol = Get-Volume -DriveLetter $driveLetter -ErrorAction SilentlyContinue
if ($vol) {
    Write-Info "磁盘 $($driveLetter): 文件系统 = $($vol.FileSystemType)，剩余 $([math]::Round($vol.SizeRemaining/1GB,1)) GB"
    if ($vol.FileSystemType -notin @('NTFS', 'ReFS')) {
        Write-Warn2 "该卷不是 NTFS/ReFS（$($vol.FileSystemType)）：不支持 ACL 修复，建议把项目放到 NTFS 磁盘"
    }
}

# 1.2 只读 / 系统 属性
if (Test-Path -LiteralPath $viteCache) {
    $item = Get-Item -LiteralPath $viteCache -Force
    Write-Info ".vite 属性 = $($item.Attributes)"
    if ($item.Attributes -band [IO.FileAttributes]::ReadOnly) {
        Write-Warn2 ".vite 目录带 ReadOnly 属性（从压缩包/网盘/只读共享拷过来的典型特征）"
    }
} else {
    Write-Info '.vite 目录不存在（尚未预构建，或已被清理）'
}

# 1.3 残留的 deps_temp_*
if (Test-Path -LiteralPath $viteCache) {
    $temps = @(Get-ChildItem -LiteralPath $viteCache -Force -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like 'deps_temp_*' })
    if ($temps.Count -gt 0) {
        Write-Warn2 "发现 $($temps.Count) 个残留临时目录：$($temps.Name -join ', ')  （上次 dev 崩溃/被杀留下的）"
    }
}

# 1.4 ACL：当前用户是否对 .vite 有写权限
if (Test-Path -LiteralPath $viteCache) {
    $acl = Get-Acl -LiteralPath $viteCache -ErrorAction SilentlyContinue
    if ($acl) {
        $me = "$env:USERDOMAIN\$env:USERNAME"
        $hasWrite = $false
        foreach ($ace in $acl.Access) {
            if ($ace.AccessControlType -eq 'Deny') {
                Write-Warn2 "存在拒绝项: $($ace.IdentityReference) $($ace.FileSystemRights)"
            }
            if ($ace.AccessControlType -eq 'Allow' -and
                ($ace.IdentityReference -eq $me -or $ace.IdentityReference -eq 'BUILTIN\Users' -or $ace.IdentityReference -eq 'NT AUTHORITY\Authenticated Users')) {
                if ($ace.FileSystemRights -match 'Write|Modify|FullControl') { $hasWrite = $true }
            }
        }
        if ($hasWrite) { Write-Ok "$me 对 .vite 有写权限" } else { Write-Warn2 "$me 未在 ACL 中拿到写权限（典型：管理员装过依赖 / 从别的机器整目录拷贝）" }
        $orphan = @($acl.Access | Where-Object {
                $_.IdentityReference -like 'S-1-5-21-*' -or $_.IdentityReference -like '*\*' -and
                -not (Test-Path "AD:\$($_.IdentityReference)" -ErrorAction SilentlyContinue)
            })
        if ($orphan.Count -gt 0) { Write-Info "ACL 中可能有来自其它机器/域、当前系统不存在的账户（SID 失效）" }
    }
} else {
    # .vite 不存在时，退一步看 node_modules
    $nm = Get-Item -LiteralPath $nodeModules -Force -ErrorAction SilentlyContinue
    if ($nm) {
        Write-Info "node_modules 属性 = $($nm.Attributes)"
        if ($nm.Attributes -band [IO.FileAttributes]::ReadOnly) {
            Write-Warn2 "node_modules 目录带 ReadOnly 属性（会向下继承，导致 .vite 无法写入）"
        }
    }
}

# 1.5 是否有别的进程占着这个项目（旧 dev 进程没关 / 另一个 IDE 在跑）
$busy = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $_.ProcessName -in @('node', 'electron', 'vite', 'esbuild') -and
        $_.Path -and $_.Path.StartsWith($ProjectPath, [StringComparison]::OrdinalIgnoreCase)
    })
if ($busy.Count -gt 0) {
    Write-Warn2 "以下进程正占用本项目，会导致 rename/delete 被拒绝："
    $busy | ForEach-Object { Write-Info ("pid={0} {1}  {2}" -f $_.Id, $_.ProcessName, $_.Path) }
} else {
    Write-Ok '没有本项目内的 node/electron/esbuild 进程占用'
}

# 1.6 Defender 受控文件夹 / 实时保护
try {
    $mp = Get-MpPreference -ErrorAction Stop
    Write-Info "Defender 实时监控 RealTimeProtectionEnabled = $((Get-MpComputerStatus -ErrorAction SilentlyContinue).RealTimeProtectionEnabled)"
    Write-Info "Defender 受控文件夹访问 EnableControlledFolderAccess = $($mp.EnableControlledFolderAccess)"
    if ($mp.EnableControlledFolderAccess -and $mp.EnableControlledFolderAccess -ne 0) {
        Write-Warn2 '受控文件夹访问已开启：若项目位于被保护目录会被拦截写入'
    }
} catch {
    Write-Info 'Defender 不可用（第三方杀软或已禁用），如装有 360/火绒请把项目目录加入信任/排除'
}

# 1.7 同步盘检测（OneDrive / 微云 / 坚果云 / 百度网盘 会锁文件）
$syncHints = @('OneDrive', 'OneDriveTemp', 'iCloudDrive', 'Nutstore', '坚果云', 'Weiyun', '微云', 'BaiduNetdisk', 'Dropbox', 'Google Drive')
foreach ($h in $syncHints) {
    if ($ProjectPath -like "*$h*") { Write-Warn2 "项目路径看起来在同步盘内（$h），同步客户端会锁定文件，建议移出" }
}

# ---------- 1.8 写入探针：区分「目录权限问题」与「按扩展名拦截」 ----------
if ($Probe) {
    Write-Step '1.8 写入探针'
    $probeDir = Join-Path $viteCache ('probe_' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    $madeDir = $false
    try {
        New-Item -ItemType Directory -Force -Path $probeDir -ErrorAction Stop | Out-Null
        $madeDir = $true
        Write-Info "探针目录: $probeDir"
    } catch {
        Write-Warn2 "连目录都创建失败: $($_.Exception.Message)"
    }

    if ($madeDir) {
        $mapPayload = [Text.Encoding]::UTF8.GetBytes('{"version":3,"sources":["x.ts"],"mappings":"AAAA"}')
        $cases = @(
            @{ Name = 'probe.js'; Data = [Text.Encoding]::UTF8.GetBytes('export const a = 1;') },
            @{ Name = 'probe.js.map'; Data = $mapPayload },
            @{ Name = 'probe.map'; Data = $mapPayload },
            @{ Name = 'probe.css'; Data = [Text.Encoding]::UTF8.GetBytes('a{color:red}') },
            @{ Name = 'probe.json'; Data = [Text.Encoding]::UTF8.GetBytes('{"a":1}') },
            @{ Name = 'probe.txt'; Data = [Text.Encoding]::UTF8.GetBytes('x') },
            @{ Name = 'chunk-AAAAAAAA.js'; Data = [Text.Encoding]::UTF8.GetBytes('export const b = 2;') },
            @{ Name = 'chunk-AAAAAAAA.js.map'; Data = $mapPayload }
        )
        $fails = 0
        foreach ($c in $cases) {
            $fp = Join-Path $probeDir $c.Name
            try {
                [IO.File]::WriteAllBytes($fp, $c.Data)
                Write-Ok ("可写  {0}" -f $c.Name)
            } catch {
                $fails++
                Write-Warn2 ("被拒  {0}  ::  {1}" -f $c.Name, $_.Exception.Message)
            }
        }
        if ($fails -eq 0) {
            Write-Ok '全部扩展名可写 -> 目录权限正常；dev 失败更可能是缓存脏、进程占用或并发'
        } elseif ($fails -lt $cases.Count) {
            Write-Warn2 '部分扩展名被拒 -> 高度怀疑安全软件 / DLP 加密客户端按扩展名或内容拦截'
        } else {
            Write-Warn2 '全部写入被拒 -> 目录权限、卷文件系统或安全软件整体拦截'
        }
        # 探针目录无论 DryRun 与否都清理掉，避免污染 node_modules
        try {
            Remove-Item -LiteralPath $probeDir -Recurse -Force -ErrorAction Stop
            Write-Info '探针目录已清理'
        } catch {
            Write-Warn2 "探针目录删不掉（同样被拦/被锁）: $probeDir"
        }
    }
}

# ---------- 2. 结束占用进程 ----------
Write-Step '2/4 结束占用本项目的进程'
if ($busy.Count -gt 0) {
    if ($DryRun) {
        Write-Info 'DryRun：跳过'
    } else {
        foreach ($p in $busy) {
            try { Stop-Process -Id $p.Id -Force -ErrorAction Stop; Write-Ok "已结束 pid=$($p.Id) $($p.ProcessName)" }
            catch { Write-Warn2 "无法结束 pid=$($p.Id)：$($_.Exception.Message)" }
        }
        Start-Sleep -Milliseconds 600
    }
} else {
    Write-Ok '无需处理'
}

# ---------- 3. 修属性 + 修 ACL ----------
Write-Step '3/4 清除只读属性并重建 ACL'

$targets = @()
if (Test-Path -LiteralPath $viteCache) { $targets += $viteCache }
elseif (Test-Path -LiteralPath $nodeModules) { $targets += $nodeModules }

foreach ($t in $targets) {
    if ($DryRun) { Write-Info "DryRun：将对 $t 执行 attrib -R /S /D 与 icacls reset/grant"; continue }

    # 3.1 去掉只读/系统/隐藏
    try {
        & attrib.exe -R -S "$t" /S /D 2>&1 | Out-Null
        Write-Ok "已清除只读属性: $t"
    } catch { Write-Warn2 "attrib 失败: $($_.Exception.Message)" }

    # 3.2 夺取所有权（普通用户对别人建的目录常常没有 WRITE_DAC 权限）
    try {
        & takeown.exe /F "$t" /R /D Y 2>&1 | Out-Null
        Write-Ok "takeown 完成: $t"
    } catch { Write-Warn2 "takeown 失败（可忽略，继续尝试 icacls）" }

    # 3.3 重置继承权限（会清掉从别处继承来的、含失效 SID 的 ACL）
    try {
        & icacls.exe "$t" /reset /T /C /Q 2>&1 | Out-Null
        Write-Ok "icacls /reset 完成: $t"
    } catch { Write-Warn2 "icacls /reset 失败: $($_.Exception.Message)" }

    # 3.4 显式授予当前用户完全控制并向下继承
    $me = "$env:USERDOMAIN\$env:USERNAME"
    try {
        & icacls.exe "$t" /grant "${me}:(OI)(CI)F" /T /C /Q 2>&1 | Out-Null
        Write-Ok "已授予 ${me} 完全控制: $t"
    } catch { Write-Warn2 "icacls /grant 失败: $($_.Exception.Message)" }

    # 3.5 授予 Builtin Users 修改权限（某些环境以不同用户身份跑 dev）
    try {
        & icacls.exe "$t" /grant "*S-1-5-32-545:(OI)(CI)M" /T /C /Q 2>&1 | Out-Null
        Write-Ok '已授予 BUILTIN\Users 修改权限'
    } catch { }
}

# ---------- 4. 删缓存 ----------
Write-Step '4/4 删除失效缓存'

function Remove-Target([string]$path) {
    # 安全校验：必须位于本项目内，且叶子名在白名单
    $full = [IO.Path]::GetFullPath($path)
    if (-not $full.StartsWith($ProjectPath + '\', [StringComparison]::OrdinalIgnoreCase)) {
        Write-Warn2 "拒绝删除项目外路径: $full"
        return
    }
    $leaf = Split-Path -Leaf $full
    if ($leaf -notin @('.vite', 'node_modules', 'deps', 'deps_temp')) {
        if ($leaf -notlike 'deps_temp_*') {
            Write-Warn2 "拒绝删除非白名单目录: $full"
            return
        }
    }
    if (-not (Test-Path -LiteralPath $full)) { Write-Info "不存在，跳过: $full"; return }
    if ($DryRun) { Write-Info "DryRun：将删除 $full"; return }
    for ($i = 1; $i -le 3; $i++) {
        try {
            Remove-Item -LiteralPath $full -Recurse -Force -ErrorAction Stop
            Write-Ok "已删除: $full"
            return
        } catch {
            Write-Warn2 "第 $i 次删除失败: $($_.Exception.Message)"
            Start-Sleep -Milliseconds 800
            & attrib.exe -R "$full" /S /D 2>&1 | Out-Null
            & icacls.exe "$full" /grant "${env:USERDOMAIN}\${env:USERNAME}:(OI)(CI)F" /T /C /Q 2>&1 | Out-Null
        }
    }
    Write-Warn2 "仍无法删除，请重启电脑后重试（文件被内核/杀软锁定）: $full"
}

if ($Reinstall) {
    Write-Warn2 '-Reinstall 指定：将删除整个 node_modules 并重新安装'
    Remove-Target $nodeModules
} else {
    Remove-Target $viteCache
}

# ---------- 5. 收尾 ----------
Write-Step '完成'
if ($DryRun) {
    Write-Host 'DryRun 结束，未做修改。去掉 -DryRun 再执行一次即可修复。' -ForegroundColor Yellow
    exit 0
}

if ($Reinstall) {
    if (Test-Path -LiteralPath $nodeModules) {
        Write-Warn2 'node_modules 未能删除干净，已中止重装，请重启后重试'
        exit 1
    }
    Write-Host "`n正在执行 pnpm install ..." -ForegroundColor Cyan
    Push-Location $ProjectPath
    try { & pnpm install } finally { Pop-Location }
}

Write-Host @"

下一步：
  pnpm dev

若仍报 Access is denied：
  a) 把整个项目目录加入杀软（Defender/360/火绒）排除项：
     Add-MpPreference -ExclusionPath "$ProjectPath"
  b) 项目若在同步盘（OneDrive/微云/坚果云/百度网盘）内，移出到本地磁盘
  c) 把 Vite 缓存移出 node_modules（永久规避权限问题），见 electron.vite.config.ts 的 cacheDir
"@ -ForegroundColor Cyan
