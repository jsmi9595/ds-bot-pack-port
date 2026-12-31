# 同步推送到 GitHub（分支默认 main）。
# 凭据走 GITHUB_PAT 密钥（classic PAT，repo scope）。
# 注意 1：该账号的 git 端点对 x-access-token 用户名返回 401，
#   必须用「token 作用户名、x-oauth-basic 作用密码」的组合（已实测 200）。
# 注意 2：嵌套 powershell -File 拿不到密钥（工具链会重写命令里的 $env:DSH_SECRET_*），
#   同步时直接在代理的 pwsh 里内联执行下面三行：
#     $git='C:\DSH-work\.tools\MinGit\cmd\git.exe'; $t=$env:DSH_SECRET_GITHUB_PAT.Trim()
#     & $git push "https://${t}:x-oauth-basic@github.com/jsmi9595/ds-bot-pack-port.git" main
#   本文件是配方的可执行记录，直接跑它需要 ExecutionPolicy 放行且密钥在环境里。
$ErrorActionPreference = 'Stop'
$git = 'C:\DSH-work\.tools\MinGit\cmd\git.exe'
$repo = Split-Path $PSScriptRoot -Parent
Set-Location $repo
$branch = if ($args.Count -gt 0) { $args[0] } else { 'main' }
$token = $env:DSH_SECRET_GITHUB_PAT.Trim()
if (-not $token) { throw 'GITHUB_PAT not set' }
$url = "https://${token}:x-oauth-basic@github.com/jsmi9595/ds-bot-pack-port.git"
& $git push $url $branch 2>&1
Write-Output "push exit: $LASTEXITCODE ($branch)"
exit $LASTEXITCODE