param()

$envFile = Join-Path (Split-Path -Parent $PSScriptRoot) ".env.local"
$secureKey = Read-Host "Enter a rotated RailRadar API key" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
    $apiKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

if ([string]::IsNullOrWhiteSpace($apiKey)) {
    throw "RailRadar API key cannot be empty."
}

[IO.File]::WriteAllLines($envFile, @("RAILRADAR_API_KEY=$apiKey"))
Write-Host "RailRadar API key stored in gitignored .env.local."
