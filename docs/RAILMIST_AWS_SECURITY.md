# RailMist AWS Security

## Implemented in infrastructure

- Cognito JWT authorizer on the HTTP API.
- Cognito password policy.
- Private S3 bucket with public access blocked and AES256 encryption.
- DynamoDB on-demand tables.
- Least-privilege-oriented SAM policies, subject to template review.
- KMS/Secrets Manager are not yet fully integrated and require secrets/key decisions.

## Implemented in backend

- AWS runtime refuses to fall back to local storage when required table configuration is missing.
- Cognito token verification can be enabled explicitly in AWS mode.
- Production ingestion is key-gated.
- Journey records carry an authenticated Cognito subject and journey-scoped middleware rejects cross-owner access.
- S3 dataset uploads and downloads are owner-metadata gated and signed URLs expire.
- Observation ingestion checks journey ownership in authenticated API mode.
- Replay start checks existing journey ownership and assigns replay journeys to the authenticated subject.
- History listing is filtered to owned journey IDs.

## Remaining

- Per-user journey ownership and DynamoDB owner predicates.
- KMS customer-managed keys or AWS-managed keys as justified.
- Secrets Manager ingestion/provider secret integration.
- Complete JWT claim and API Gateway authorizer integration tests.
- IAM policy review after SAM build.
- WAF/rate protection if justified and supported.

## Non-negotiable

- No credentials or secrets in source, logs or VITE variables.
- No live railway claim without an authorized provider.
- No AWS deployment or resource changes without explicit approval.
