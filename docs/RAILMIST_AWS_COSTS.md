# RailMist AWS Cost Model

This is an estimate, not a quote. Region: ap-south-1; environment: development.

## Principal services

- API Gateway HTTP API: request volume plus data transfer.
- Lambda: requests and GB-seconds.
- DynamoDB: on-demand read/write request units and storage.
- Cognito: monthly active users and feature tier.
- S3: storage, requests, and data transfer.
- CloudWatch Logs: ingestion/storage/retention.
- EventBridge/SNS: events/messages where used.
- Amplify Hosting: build minutes/storage/data transfer.

## Low-cost assumptions

- On-demand DynamoDB.
- Short log retention (7-14 days).
- No NAT Gateway or always-on compute.
- SNS disabled or minimal until consented delivery is configured.
- Cognito only for registered/active users.
- No unnecessary Step Functions.

## Controls

- Set AWS budgets and billing alarms in account owner console.
- Review DynamoDB, Lambda, API Gateway, Amplify, Cognito and CloudWatch usage.
- Delete unused dev stacks/resources only with explicit approval.

Activation, subscriptions or paid plans require account-owner approval.
