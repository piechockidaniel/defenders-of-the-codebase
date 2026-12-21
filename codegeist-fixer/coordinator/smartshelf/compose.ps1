# Accept the original argument list verbatim, including -d and --profile.
# Only probe "version". A failing build must never be retried on another engine.
$ErrorActionPreference = 'Stop'
$composeArgs = $args
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    foreach ($candidate in 'docker', 'docker-compose', 'podman') {
        $command = Get-Command $candidate -CommandType Application -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if (-not $command) { continue }
        $prefix = @()
        if ($candidate -ne 'docker-compose') { $prefix = @('compose') }
        & $command.Source @prefix version *> $null
        if ($LASTEXITCODE -ne 0) { continue }

        & $command.Source @prefix @composeArgs
        exit $LASTEXITCODE
    }
    throw 'Install Docker Compose or a working Podman Compose provider.'
}
finally {
    Pop-Location
}
