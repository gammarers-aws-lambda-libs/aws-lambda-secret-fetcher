# AWS Lambda Secret Fetcher

[![npm version](https://img.shields.io/npm/v/aws-lambda-secret-fetcher?style=flat-square)](https://www.npmjs.com/package/aws-lambda-secret-fetcher)
[![license](https://img.shields.io/npm/l/aws-lambda-secret-fetcher?style=flat-square)](https://www.npmjs.com/package/aws-lambda-secret-fetcher)
[![Node.js](https://img.shields.io/node/v/aws-lambda-secret-fetcher?style=flat-square)](https://www.npmjs.com/package/aws-lambda-secret-fetcher)
[![build](https://img.shields.io/github/actions/workflow/status/gammarers-aws-lambda-libs/aws-lambda-secret-fetcher/build.yml?label=build&style=flat-square)](https://github.com/gammarers-aws-lambda-libs/aws-lambda-secret-fetcher/actions/workflows/build.yml)

A TypeScript library that fetches secrets from AWS Secrets Manager through the [AWS Parameters and Secrets Lambda Extension](https://docs.aws.amazon.com/secretsmanager/latest/userguide/retrieving-secrets_lambda.html). It calls the local extension HTTP API with retries and timeouts.

## Features

- Uses the local Lambda Extension HTTP API (no AWS SDK required)
- Fails fast when `AWS_SESSION_TOKEN` is missing or blank
- Resolves the session token on every fetch from `sessionTokenProvider`, or from `AWS_SESSION_TOKEN` when that option is omitted
- Resolves the extension port from `extensionHttpPort`, then `PARAMETERS_SECRETS_EXTENSION_HTTP_PORT`, then `2773`
- Retries timeouts, network errors, and transient HTTP responses, including the extension not-ready response
- Returns `SecretString` as text when `format` is omitted or `string`, including PEM text and numeric text such as `12345`
- Parses `SecretString` as JSON when `format` is `json`, including an array, object, number, or boolean the extension already placed there, and drops prototype-pollution keys
- Treats a null `SecretString` or `SecretBinary` as an omitted field
- Decodes `SecretBinary` from standard base64 into `Uint8Array` when `format` is `binary`
- Supports `versionId` and `versionStage` for a specific secret version or staging label

## How it works

Run this library inside an AWS Lambda function that has the Parameters and Secrets Lambda Extension layer attached. On every call, `getSecretValue` resolves the session token from `sessionTokenProvider` or, when that option is omitted, from `AWS_SESSION_TOKEN`. It does not cache the token. It requests `http://localhost:{port}/secretsmanager/get`, and retries while the extension is not ready. The payload must contain exactly one secret value. `SecretString` may be a non-empty string, or an array, object, number, or boolean that the extension already parsed. `SecretBinary` may be a non-empty standard base64 string. The unused field may be omitted or null. When `format` is omitted or `string`, `SecretString` is returned as text. When `format` is `json`, string text is parsed with `quiet-json-parser`, which drops prototype-pollution keys, and an array, object, number, or boolean already placed in `SecretString` is returned as-is. Text that is not JSON is rejected. Set `format` to `binary` to decode `SecretBinary` as `Uint8Array`. Any other format rejects a binary secret. `format: 'string'` rejects a non-string `SecretString`.

If the session token is missing or blank, the call throws `SecretFetcherSessionTokenError` and does not contact the extension. A `sessionTokenProvider` result that is not a string throws the same error. Check a specific `SecretFetcher*Error` subclass before the `SecretFetcherError` base class.

## Installation

### npm

```bash
npm install aws-lambda-secret-fetcher
```

### yarn

```bash
yarn add aws-lambda-secret-fetcher
```

### pnpm

```bash
pnpm add aws-lambda-secret-fetcher
```

## Usage

```typescript
import { secretFetcher } from 'aws-lambda-secret-fetcher';

const apiKey = await secretFetcher.getSecretValue('my-api-key');
```

Set `format` to `json` and pass a type argument when the secret is JSON. Set `format` to `binary` for a binary secret. Omitted `format` returns the secret text.

```typescript
import { secretFetcher } from 'aws-lambda-secret-fetcher';

interface DbCredentials {
  username: string;
  password: string;
  host: string;
}

const credentials = await secretFetcher.getSecretValue<DbCredentials>('my-db-credentials', {
  format: 'json',
});
console.log(credentials.username);

const certificate = await secretFetcher.getSecretValue('my-binary-secret', {
  format: 'binary',
});
console.log(certificate.byteLength);
```

When the extension layer sets `PARAMETERS_SECRETS_EXTENSION_HTTP_PORT`, omit the port. Set `extensionHttpPort` only to override that variable or the default.

```typescript
import { secretFetcher, type GetSecretValueOptions } from 'aws-lambda-secret-fetcher';

const options: GetSecretValueOptions = {
  timeoutMs: 3000,
  retries: 5,
  baseBackoffMs: 500,
};

const secret = await secretFetcher.getSecretValue('my-secret', options);

const onCustomPort = await secretFetcher.getSecretValue('my-secret', {
  extensionHttpPort: 9999,
});

// Fetch a staging label during rotation (AWSCURRENT, AWSPREVIOUS, AWSPENDING, or a custom label)
const pending = await secretFetcher.getSecretValue('my-secret', {
  versionStage: 'AWSPENDING',
});
```

SnapStart can refresh credentials after restore. Install `@aws-sdk/credential-providers` in the function and pass a `sessionTokenProvider` that reads the credential provider chain inside the callback. A provider created during init can keep a stale session token. A missing token throws `SecretFetcherSessionTokenError`.

```typescript
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';
import { secretFetcher } from 'aws-lambda-secret-fetcher';

const rotated = await secretFetcher.getSecretValue('my-secret', {
  sessionTokenProvider: async () => {
    const { sessionToken } = await fromNodeProviderChain()();
    return sessionToken ?? '';
  },
});
```

## Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `extensionHttpPort` | `string \| number` | `PARAMETERS_SECRETS_EXTENSION_HTTP_PORT` or `2773` | TCP port the extension listens on at `localhost`. Highest precedence when set. Must be an integer between 1 and 65535. |
| `versionId` | `string` | _(omitted)_ | Secret version UUID (`versionId` query parameter). When omitted, the extension uses `versionStage` or AWSCURRENT. |
| `versionStage` | `string` | _(omitted)_ | Staging label (`versionStage` query parameter), such as `AWSCURRENT`, `AWSPREVIOUS`, or `AWSPENDING`. When omitted, the extension defaults to AWSCURRENT. |
| `timeoutMs` | `number` | `2000` | Request timeout in milliseconds per attempt |
| `retries` | `number` | `3` | Maximum number of attempts (including the first request) |
| `baseBackoffMs` | `number` | `300` | Base delay in milliseconds for backoff between retries |
| `sessionTokenProvider` | `SessionTokenProvider` | read `AWS_SESSION_TOKEN` | Called on every fetch. Return the Lambda session token. A blank or non-string result throws `SecretFetcherSessionTokenError`. Exceptions from the provider propagate. |
| `format` | `SecretValueFormat` | `string` | `string` returns `SecretString` text. `json` parses JSON. `binary` decodes `SecretBinary` as `Uint8Array`. A mismatch throws `SecretFetcherResponseError`. |

## Requirements

- Node.js >= 20.0.0

## License

This project is licensed under the (Apache-2.0) License.
