param(
    [string]$Profile = "railmist-dev",
    [string]$Region = "ap-south-1",
    [string]$Template = "infra/template.yaml"
)

$ErrorActionPreference = "Stop"

foreach ($command in @("aws", "sam", "cfn-lint")) {
    if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
        throw "Required command '$command' is not available."
    }
}

sam validate --lint --template-file $Template
cfn-lint $Template

try {
    aws sts get-caller-identity --profile $Profile --region $Region | Out-Host
}
catch {
    throw "AWS identity check failed. Resolve profile/authentication first."
}

Write-Host "Local deployment prerequisites validated. No AWS resources were created."
