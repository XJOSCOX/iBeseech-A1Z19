$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$node = (Get-Command node.exe -CommandType Application).Source
$supervisor = Join-Path $PSScriptRoot 'founder-service.mjs'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$name = 'iBeseech Founder Center ' + $identity.User.Value
$action = New-ScheduledTaskAction -Execute $node -Argument ('"' + $supervisor + '"') -WorkingDirectory $repo
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
$logon = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
$existing = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue

if (-not $existing) {
    try {
        $startup = New-ScheduledTaskTrigger -AtStartup
        $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType S4U -RunLevel Limited
        Register-ScheduledTask -TaskName $name -Action $action -Trigger @($startup, $logon) `
            -Settings $settings -Principal $principal -ErrorAction Stop | Out-Null
        Write-Host 'Registered automatic startup at Windows boot and sign-in.'
    } catch {
        if ($_.Exception.HResult -ne -2147024891 -and $_.CategoryInfo.Category -ne 'PermissionDenied') { throw }
        $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
        Register-ScheduledTask -TaskName $name -Action $action -Trigger $logon `
            -Settings $settings -Principal $principal | Out-Null
        Write-Host 'Windows denied pre-sign-in registration. Registered automatic startup at Windows sign-in.'
    }
} elseif ($existing.Actions.Execute -ne $node -or $existing.Actions.Arguments -ne $action.Arguments) {
    throw 'The existing Founder Center task points to a different Node installation or checkout. Check its action in Task Scheduler.'
}

if ((Get-ScheduledTask -TaskName $name).State -ne 'Running') {
    Start-ScheduledTask -TaskName $name
}
Write-Host 'Founder Center: http://localhost:3200'
Write-Host 'Local logs: .tmp/founder-service/service.log'
