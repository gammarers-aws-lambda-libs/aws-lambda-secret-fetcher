import { defaultShouldRetry, fetchRetrier, type RequestOptions } from 'fetch-retrier';
import {
  buildGetSecretUrl,
  resolveAwsSessionToken,
  resolveExtensionHttpPort,
  type SessionTokenProvider,
} from './core/extension-http';
import { readSecretValue, SECRET_VALUE_FORMAT, type SecretValueFormat } from './core/secret-response';

export type { SecretValueFormat, SessionTokenProvider };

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
 * Options that return `SecretString` as text.
 * JSON text is not parsed.
 */
export interface GetSecretValueStringOptions extends GetSecretValueOptions {
  /** Return `SecretString` as text. */
  format?: typeof SECRET_VALUE_FORMAT.STRING;
}

/**
 * Options that parse `SecretString` as JSON.
 */
export interface GetSecretValueJsonOptions extends GetSecretValueOptions {
  /** Parse `SecretString` as JSON. */
  format: typeof SECRET_VALUE_FORMAT.JSON;
}

/**
 * Options for fetching a binary secret.
 * `format` selects `SecretBinary` instead of `SecretString`.
 */
export interface GetSecretValueBinaryOptions extends GetSecretValueOptions {
  /** Decode `SecretBinary` as `Uint8Array`. */
  format: typeof SECRET_VALUE_FORMAT.BINARY;
}

/**
 * Fetches a secret from the Lambda extension.
 * `format` selects text, JSON, or binary. Omitting `format` returns `SecretString` text.
 */
interface GetSecretValue {
  /**
   * Fetches a binary secret from the AWS Lambda Parameters and Secrets Extension.
   *
   * @param name - Secret name (identifier) to fetch
   * @param options - Port, version, timeout, retry, backoff, session token, and `format: 'binary'`
   * @returns `SecretBinary` decoded from standard base64 as `Uint8Array`
   * @throws {import('./core/errors').SecretFetcherSessionTokenError} If the session token is missing, blank, or not a string
   * @throws {import('./core/errors').SecretFetcherPortError} If the extension HTTP port is invalid
   * @throws {import('./core/errors').SecretFetcherResponseError} If the payload is not `SecretBinary` or the response format is invalid
   * @throws {import('./core/errors').SecretFetcherBinaryError} If `SecretBinary` is not standard base64
   * @throws {import('strict-env-resolver').StrictEnvValidationError} If an environment variable value is invalid
   * @throws {import('fetch-retrier').FetchRetrierHttpError} On non-retriable HTTP responses or after the last retriable attempt
   * @throws {import('fetch-retrier').FetchRetrierNetworkError} On network failures after the last attempt
   * @throws {import('fetch-retrier').FetchRetrierAbortError} On per-attempt timeout after the last attempt
   * @throws {import('fetch-retrier').FetchRetrierInvalidOptionsError} If retries, timeoutMs, or baseBackoffMs are invalid
   */
  (name: string, options: GetSecretValueBinaryOptions): Promise<Uint8Array>;
  /**
   * Fetches a JSON secret from the AWS Lambda Parameters and Secrets Extension.
   *
   * @param name - Secret name (identifier) to fetch
   * @param options - Port, version, timeout, retry, backoff, session token, and `format: 'json'`
   * @returns `SecretString` parsed as JSON. An array, object, number, or boolean already placed in `SecretString` is returned as T.
   * @throws {import('./core/errors').SecretFetcherSessionTokenError} If the session token is missing, blank, or not a string
   * @throws {import('./core/errors').SecretFetcherPortError} If the extension HTTP port is invalid
   * @throws {import('./core/errors').SecretFetcherResponseError} If the payload is `SecretBinary`, the text is not JSON, or the response format is invalid
   * @throws {import('strict-env-resolver').StrictEnvValidationError} If an environment variable value is invalid
   * @throws {import('fetch-retrier').FetchRetrierHttpError} On non-retriable HTTP responses or after the last retriable attempt
   * @throws {import('fetch-retrier').FetchRetrierNetworkError} On network failures after the last attempt
   * @throws {import('fetch-retrier').FetchRetrierAbortError} On per-attempt timeout after the last attempt
   * @throws {import('fetch-retrier').FetchRetrierInvalidOptionsError} If retries, timeoutMs, or baseBackoffMs are invalid
   */
  <T = unknown>(name: string, options: GetSecretValueJsonOptions): Promise<T>;
  /**
   * Fetches a text secret from the AWS Lambda Parameters and Secrets Extension.
   *
   * @param name - Secret name (identifier) to fetch
   * @param options - Optional port, version, timeout, retry, backoff, session token, and `format: 'string'`
   * @returns `SecretString` text. JSON text is not parsed.
   * @throws {import('./core/errors').SecretFetcherSessionTokenError} If the session token is missing, blank, or not a string
   * @throws {import('./core/errors').SecretFetcherPortError} If the extension HTTP port is invalid
   * @throws {import('./core/errors').SecretFetcherResponseError} If the payload is `SecretBinary`,
   * `SecretString` is not a string, or the response format is invalid
   * @throws {import('strict-env-resolver').StrictEnvValidationError} If an environment variable value is invalid
   * @throws {import('fetch-retrier').FetchRetrierHttpError} On non-retriable HTTP responses or after the last retriable attempt
   * @throws {import('fetch-retrier').FetchRetrierNetworkError} On network failures after the last attempt
   * @throws {import('fetch-retrier').FetchRetrierAbortError} On per-attempt timeout after the last attempt
   * @throws {import('fetch-retrier').FetchRetrierInvalidOptionsError} If retries, timeoutMs, or baseBackoffMs are invalid
   */
  (name: string, options?: GetSecretValueStringOptions): Promise<string>;
}

/**
 * Fetches a secret value from the AWS Lambda Parameters and Secrets Extension (default localhost:2773).
 * If `extensionHttpPort` is not provided, uses `process.env.PARAMETERS_SECRETS_EXTENSION_HTTP_PORT`.
 * Uses retries with full jitter backoff for transient errors (fetch-retrier defaults and extension "not ready").
 * `format: 'string'` or an omitted format returns `SecretString` text. `format: 'json'` parses JSON. `format: 'binary'` returns decoded `SecretBinary`.
 *
 * @param name - Secret name (identifier) to fetch
 * @param options - Port, version, timeout, retry, backoff, session token, and optional `format`
 * @returns For `format: 'binary'`, `SecretBinary` decoded as `Uint8Array`.
 * For `format: 'json'`, parsed JSON. An array, object, number, or boolean already placed in `SecretString` is returned as T.
 * For `format: 'string'` or an omitted format, `SecretString` text.
 * @throws {import('./core/errors').SecretFetcherSessionTokenError} If the session token is missing, blank, or not a string
 * @throws {import('./core/errors').SecretFetcherPortError} If the extension HTTP port is invalid
 * @throws {import('./core/errors').SecretFetcherResponseError} If the response format is invalid, or `format` does not match the populated field
 * @throws {import('./core/errors').SecretFetcherBinaryError} If `format` is `binary` and `SecretBinary` is not standard base64
 * @throws {import('strict-env-resolver').StrictEnvValidationError} If an environment variable value is invalid
 * @throws {import('fetch-retrier').FetchRetrierHttpError} On non-retriable HTTP responses or after the last retriable attempt
 * @throws {import('fetch-retrier').FetchRetrierNetworkError} On network failures after the last attempt
 * @throws {import('fetch-retrier').FetchRetrierAbortError} On per-attempt timeout after the last attempt
 * @throws {import('fetch-retrier').FetchRetrierInvalidOptionsError} If retries, timeoutMs, or baseBackoffMs are invalid
 */
const getSecretValue = async <T>(
  name: string,
  options: GetSecretValueStringOptions | GetSecretValueJsonOptions | GetSecretValueBinaryOptions = {},
): Promise<string | T | Uint8Array> => {
  const {
    extensionHttpPort,
    versionId,
    versionStage,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
    sessionTokenProvider,
  } = options;
  const requestedFormat = 'format' in options ? options.format : undefined;
  const format = requestedFormat ?? SECRET_VALUE_FORMAT.STRING;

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

  return readSecretValue<T>(raw, format);
};

// One implementation serves three call signatures. Callers see Promise<Uint8Array>, Promise<T>, or Promise<string>.
const getSecretValueOverload = getSecretValue as GetSecretValue;

/**
 * Client for fetching secrets from the AWS Lambda Secrets Manager Extension.
 */
export const secretFetcher = {
  getSecretValue: getSecretValueOverload,
};
