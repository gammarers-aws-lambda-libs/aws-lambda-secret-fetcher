import { defaultShouldRetry, fetchRetrier, type RequestOptions } from 'fetch-retrier';
import {
  buildGetSecretUrl,
  resolveAwsSessionToken,
  resolveExtensionHttpPort,
  type SessionTokenProvider,
} from './core/extension-http';
import { readSecretValue } from './core/secret-response';

export type { SessionTokenProvider };

/**
 * HTTP status the extension returns while it is still starting.
 */
const EXTENSION_NOT_READY_STATUS = 400;

/**
 * Body pattern for the extension "not ready to serve traffic" response.
 */
const EXTENSION_NOT_READY_BODY = /not\s+ready.*traffic/i;

/** Header that carries the Lambda session token to the extension. */
const EXTENSION_TOKEN_HEADER = 'X-Aws-Parameters-Secrets-Token';

/** Default per-attempt request timeout in milliseconds. */
const DEFAULT_TIMEOUT_MS = 2000;
/** Default maximum number of attempts (including the first request). */
const DEFAULT_RETRIES = 3;
/** Default base delay in milliseconds for backoff between retries. */
const DEFAULT_BASE_BACKOFF_MS = 300;

/**
 * Options for fetching a secret from the Secrets Manager Extension.
 */
export interface GetSecretValueOptions {
  /**
   * Extension HTTP port for the local extension endpoint.
   *
   * If omitted, this library reads `process.env.PARAMETERS_SECRETS_EXTENSION_HTTP_PORT`
   * and falls back to `2773`.
   */
  extensionHttpPort?: string | number;
  /**
   * Unique identifier of the secret version to fetch (`versionId` query parameter).
   * When omitted, the extension uses the version selected by `versionStage` or AWSCURRENT.
   */
  versionId?: string;
  /**
   * Staging label of the secret version to fetch (`versionStage` query parameter).
   * Common values: `AWSCURRENT`, `AWSPREVIOUS`, `AWSPENDING`.
   * When omitted, the extension defaults to AWSCURRENT.
   */
  versionStage?: string;
  /** Request timeout in milliseconds. Default: 2000 */
  timeoutMs?: number;
  /** Maximum number of attempts (including the first request). Default: 3 */
  retries?: number;
  /** Base delay in milliseconds for backoff between retries. Default: 300 */
  baseBackoffMs?: number;
  /**
   * Supplies the Lambda session token for `X-Aws-Parameters-Secrets-Token`.
   * Invoked on every `getSecretValue` call. The result is not cached.
   * When omitted, `AWS_SESSION_TOKEN` is read on that call.
   * A blank or non-string result throws `SecretFetcherSessionTokenError`.
   * An exception from the provider propagates to the caller.
   */
  sessionTokenProvider?: SessionTokenProvider;
}

/**
 * Fetches a secret value from the AWS Lambda Parameters and Secrets Extension (default localhost:2773).
 * If `extensionHttpPort` is not provided, uses `process.env.PARAMETERS_SECRETS_EXTENSION_HTTP_PORT`.
 * Uses retries with full jitter backoff for transient errors (fetch-retrier defaults and extension "not ready").
 *
 * @param name - Secret name (identifier) to fetch
 * @param options - Optional port, version, timeout, retry, backoff, and session token settings
 * @returns For a string SecretString, valid JSON parsed as T, otherwise the original string.
 * For SecretString that is already an array, object, number, or boolean, that value.
 * For SecretBinary, the base64 payload decoded as Uint8Array.
 * @throws {import('./core/errors').SecretFetcherSessionTokenError} If the session token is missing, blank, or not a string
 * @throws {import('./core/errors').SecretFetcherPortError} If the extension HTTP port is invalid
 * @throws {import('./core/errors').SecretFetcherResponseError} If the response format is invalid
 * @throws {import('./core/errors').SecretFetcherBinaryError} If SecretBinary is not standard base64
 * @throws {import('strict-env-resolver').StrictEnvValidationError} If an environment variable value is invalid
 * @throws {import('fetch-retrier').FetchRetrierHttpError} On non-retriable HTTP responses or after the last retriable attempt
 * @throws {import('fetch-retrier').FetchRetrierNetworkError} On network failures after the last attempt
 * @throws {import('fetch-retrier').FetchRetrierAbortError} On per-attempt timeout after the last attempt
 * @throws {import('fetch-retrier').FetchRetrierInvalidOptionsError} If retries, timeoutMs, or baseBackoffMs are invalid
 */
const getSecretValue = async <T = string>(name: string, options: GetSecretValueOptions = {}): Promise<T | Uint8Array> => {
  const {
    extensionHttpPort,
    versionId,
    versionStage,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
    sessionTokenProvider,
  } = options;

  const port = resolveExtensionHttpPort(extensionHttpPort);
  const sessionToken = await resolveAwsSessionToken(sessionTokenProvider);
  const url = buildGetSecretUrl(port, name, versionId, versionStage);

  const requestOptions: RequestOptions = {
    headers: {
      [EXTENSION_TOKEN_HEADER]: sessionToken,
    },
    retries,
    timeoutMs,
    baseBackoffMs,
    shouldRetry: (res, body) => {
      if (defaultShouldRetry(res, body)) {
        return true;
      }

      // Extension may return 400 + "not ready to serve traffic" while initializing; retry in that case
      return res.status === EXTENSION_NOT_READY_STATUS && EXTENSION_NOT_READY_BODY.test(body);
    },
  };

  const response = await fetchRetrier(url, requestOptions);
  const raw = await response.json();

  return readSecretValue<T>(raw);
};

/**
 * Client for fetching secrets from the AWS Lambda Secrets Manager Extension.
 */
export const secretFetcher = {
  getSecretValue,
};
