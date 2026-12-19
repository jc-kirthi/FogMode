param(
    [Parameter(Mandatory = $true)][string]$ApiUrl,
    [string]$IdToken
)

$ErrorActionPreference = "Stop"
$headers = @{ "Content-Type" = "application/json" }
if ($IdToken) { $headers["Authorization"] = "Bearer $IdToken" }

try {
    Invoke-RestMethod -Uri "$ApiUrl/health" -Headers $headers -TimeoutSec 15 | ConvertTo-Json -Depth 5
}
catch {
    throw "Health smoke test failed: $($_.Exception.Message)"
}
