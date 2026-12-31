# 同步推送到 GitHub。用法：pwsh scripts/push-github.ps1 [分支]
# 凭据走 GITHUB_PAT 密钥（classic PAT，repo scope）。
# 注意：该账号的 git 端点对 x-access-token 用户名返回 401，
# 必须用「token 作用户名、x-oauth-basic 作用密码」的组合（已实测 200）。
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