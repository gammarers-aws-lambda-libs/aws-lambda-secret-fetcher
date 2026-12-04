import { FetchRetrierHttpError } from 'fetch-retrier';
import { StrictEnvResolver, StrictEnvValidationError } from 'strict-env-resolver';
import {
  SecretFetcherBinaryError,
  SecretFetcherPortError,
  SecretFetcherResponseError,
  SecretFetcherSessionTokenError,
  secretFetcher,
} from '../src';

describe('secretFetcher.getSecretValue', () => {
  const mockFetch = jest.fn();
  const originalFetch = global.fetch;
  const extensionHttpPortEnv = 'PARAMETERS_SECRETS_EXTENSION_HTTP_PORT';
  const awsSessionTokenEnv = 'AWS_SESSION_TOKEN';

  beforeEach(() => {
    global.fetch = mockFetch;
    mockFetch.mockReset();
    delete process.env[extensionHttpPortEnv];
    process.env[awsSessionTokenEnv] = 'test-session-token';
  });

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env[extensionHttpPortEnv];
    delete process.env[awsSessionTokenEnv];
    jest.restoreAllMocks();
  });

  const okSecretResponse = () => ({
    ok: true,
    json: async () => ({
      ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
      Name: 'test-secret',
      SecretString: 'plain-secret-value',
    }),
  });

  test('should return parsed JSON when response is JSON object string', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '{"username":"admin","password":"secret"}',
      }),
    });

    const result = await secretFetcher.getSecretValue<{ username: string; password: string }>('test-secret', { format: 'json' });
    expect(result).toEqual({ username: 'admin', password: 'secret' });
  });

  test('should return parsed JSON when response is JSON array string', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '["alpha","beta","gamma"]',
      }),
    });

    const result = await secretFetcher.getSecretValue<string[]>('test-secret', { format: 'json' });
    expect(result).toEqual(['alpha', 'beta', 'gamma']);
  });

  test('should return a parsed JSON array from SecretString', async () => {
    const apiKeys = [{ name: 'ops', key: 'xxxx=' }];
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: apiKeys,
      }),
    });

    const result = await secretFetcher.getSecretValue<Array<{ name: string; key: string }>>('test-secret', { format: 'json' });
    expect(result).toEqual(apiKeys);
  });

  test('should return a parsed JSON object from SecretString', async () => {
    const credentials = { username: 'admin', password: 'secret' };
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: credentials,
      }),
    });

    const result = await secretFetcher.getSecretValue<typeof credentials>('test-secret', { format: 'json' });
    expect(result).toEqual(credentials);
  });

  test('should return a parsed number from SecretString', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: 12345,
      }),
    });

    const result = await secretFetcher.getSecretValue<number>('test-secret', { format: 'json' });
    expect(result).toBe(12345);
  });

  test('should return zero when SecretString is the number zero', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: 0,
      }),
    });

    const result = await secretFetcher.getSecretValue<number>('test-secret', { format: 'json' });
    expect(result).toBe(0);
  });

  test('should return a parsed boolean from SecretString', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: true,
      }),
    });

    const result = await secretFetcher.getSecretValue<boolean>('test-secret', { format: 'json' });
    expect(result).toBe(true);
  });

  test('should return false when SecretString is the boolean false', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: false,
      }),
    });

    const result = await secretFetcher.getSecretValue<boolean>('test-secret', { format: 'json' });
    expect(result).toBe(false);
  });

  test('should return an empty array when SecretString is an empty array', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: [],
      }),
    });

    const result = await secretFetcher.getSecretValue<unknown[]>('test-secret', { format: 'json' });
    expect(result).toEqual([]);
  });

  test('should return a PEM private key string unchanged', async () => {
    const pem = [
      '-----BEGIN PRIVATE KEY-----',
      'XXX',
      '-----END PRIVATE KEY-----',
    ].join('\n');
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: pem,
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret');
    expect(result).toBe(pem);
  });

  test('should return plain string when response is not JSON', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: 'plain-secret-value',
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret');
    expect(result).toBe('plain-secret-value');
  });

  test('should return original string when value looks like JSON but fails to parse', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '{not-valid-json',
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret');
    expect(result).toBe('{not-valid-json');
  });

  test('should return parsed value when JSON parses to a primitive', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '12345',
      }),
    });

    const result = await secretFetcher.getSecretValue<number>('test-secret', { format: 'json' });
    expect(result).toBe(12345);
  });

  test('should return numeric text unchanged when format is omitted', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '12345',
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret');
    expect(result).toBe('12345');
  });

  test('should return numeric text unchanged when format is string', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '12345',
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret', { format: 'string' });
    expect(result).toBe('12345');
  });

  test('should return JSON object text unchanged when format is omitted', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '{"username":"admin"}',
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret');
    expect(result).toBe('{"username":"admin"}');
  });

  test('should omit prototype pollution keys when format is json', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '{"username":"admin","__proto__":{"admin":true},"prototype":1,"constructor":{"prototype":{"polluted":true}}}',
      }),
    });

    const result = await secretFetcher.getSecretValue<{ username: string }>('test-secret', { format: 'json' });
    expect(result).toEqual({ username: 'admin' });
  });

  test('should throw when format is json and SecretString is not JSON', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '{not-valid-json',
      }),
    });

    const error = await secretFetcher.getSecretValue('test-secret', { format: 'json' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SecretFetcherResponseError);
    expect(error).toMatchObject({ message: 'format json requires JSON SecretString' });
  });

  test('should throw when format is string and SecretString is already parsed', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: 12345,
      }),
    });

    const error = await secretFetcher.getSecretValue('test-secret', { format: 'string' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SecretFetcherResponseError);
    expect(error).toMatchObject({ message: 'format string requires a string SecretString' });
  });

  test('should throw when format is json and the secret is binary', async () => {
    const encoded = Buffer.from([0x00, 0x01, 0xff, 0x10]).toString('base64');
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretBinary: encoded,
      }),
    });

    const error = await secretFetcher.getSecretValue('test-secret', { format: 'json' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SecretFetcherResponseError);
    expect(error).toMatchObject({ message: 'SecretBinary requires format binary' });
  });

  test('should throw when VersionId is not a string', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        VersionId: 1,
        SecretString: 'with-version-id',
      }),
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should accept a valid response that includes VersionId', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        VersionId: 'abc-version',
        SecretString: 'with-version-id',
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret');
    expect(result).toBe('with-version-id');
  });

  test('should return decoded bytes when response is a binary secret', async () => {
    const encoded = Buffer.from([0x00, 0x01, 0xff, 0x10]).toString('base64');
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretBinary: encoded,
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret', { format: 'binary' });
    expect(result).toEqual(new Uint8Array([0x00, 0x01, 0xff, 0x10]));
  });

  test('should return bytes when a binary secret looks like JSON text', async () => {
    const encoded = Buffer.from('{"a":1}', 'utf8').toString('base64');
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        VersionId: 'bin-version',
        SecretBinary: encoded,
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret', { format: 'binary' });
    expect(result).toEqual(Uint8Array.from(Buffer.from('{"a":1}', 'utf8')));
  });

  test('should throw when both SecretString and SecretBinary are present', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: 'plain-secret-value',
        SecretBinary: Buffer.from('hi').toString('base64'),
      }),
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should read SecretString when SecretBinary is null', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: 'plain-secret-value',
        SecretBinary: null,
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret');
    expect(result).toBe('plain-secret-value');
  });

  test('should read a parsed array when SecretBinary is null', async () => {
    const apiKeys = [{ name: 'ops', key: 'xxxx=' }];
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: apiKeys,
        SecretBinary: null,
      }),
    });

    const result = await secretFetcher.getSecretValue<Array<{ name: string; key: string }>>('test-secret', { format: 'json' });
    expect(result).toEqual(apiKeys);
  });

  test('should read SecretBinary when SecretString is null', async () => {
    const encoded = Buffer.from([0x00, 0x01, 0xff, 0x10]).toString('base64');
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: null,
        SecretBinary: encoded,
      }),
    });

    const result = await secretFetcher.getSecretValue('test-secret', { format: 'binary' });
    expect(result).toEqual(new Uint8Array([0x00, 0x01, 0xff, 0x10]));
  });

  test('should throw when a binary secret is read without format', async () => {
    const encoded = Buffer.from([0x00, 0x01, 0xff, 0x10]).toString('base64');
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretBinary: encoded,
      }),
    });

    const error = await secretFetcher.getSecretValue('test-secret').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SecretFetcherResponseError);
    expect(error).toMatchObject({ message: 'SecretBinary requires format binary' });
  });

  test('should throw when format is binary and SecretString is set', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: 'plain-secret-value',
      }),
    });

    const error = await secretFetcher.getSecretValue('test-secret', { format: 'binary' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SecretFetcherResponseError);
    expect(error).toMatchObject({ message: 'format binary requires SecretBinary' });
  });

  test('should throw when both SecretString and SecretBinary are null', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: null,
        SecretBinary: null,
      }),
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should throw when SecretString is empty and SecretBinary is null', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '',
        SecretBinary: null,
      }),
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should throw when SecretBinary is empty and SecretString is null', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: null,
        SecretBinary: '',
      }),
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should throw when SecretString is not a JSON value', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: undefined,
      }),
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should throw when SecretBinary is not a string', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretBinary: 1,
      }),
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should throw when SecretBinary is empty', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretBinary: '',
      }),
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should throw when SecretString is empty', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretString: '',
      }),
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should throw when SecretBinary is not standard base64', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:test',
        Name: 'test-secret',
        SecretBinary: 'not-valid-base64!!!',
      }),
    });

    await expect(secretFetcher.getSecretValue('test-secret', { format: 'binary' })).rejects.toThrow(SecretFetcherBinaryError);
  });

  test('should throw on invalid response format', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ invalid: 'response' }),
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should throw when response body is null', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => null,
    });

    await expect(secretFetcher.getSecretValue('test-secret')).rejects.toThrow(SecretFetcherResponseError);
  });

  test('should use extensionHttpPort from options when set', async () => {
    mockFetch.mockResolvedValue(okSecretResponse());

    await secretFetcher.getSecretValue('test-secret', { extensionHttpPort: 9999 });
    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:9999/secretsmanager/get?secretId=test-secret',
      expect.any(Object),
    );
  });

  describe('version query parameters', () => {
    test('should omit versionId and versionStage when unset', async () => {
      mockFetch.mockResolvedValue(okSecretResponse());

      await secretFetcher.getSecretValue('test-secret');
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:2773/secretsmanager/get?secretId=test-secret',
        expect.any(Object),
      );
    });

    test('should append versionId when set', async () => {
      mockFetch.mockResolvedValue(okSecretResponse());

      await secretFetcher.getSecretValue('test-secret', {
        versionId: '01234567-89ab-cdef-0123-456789abcdef',
      });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:2773/secretsmanager/get?secretId=test-secret&versionId=01234567-89ab-cdef-0123-456789abcdef',
        expect.any(Object),
      );
    });

    test('should append versionStage when set', async () => {
      mockFetch.mockResolvedValue(okSecretResponse());

      await secretFetcher.getSecretValue('test-secret', { versionStage: 'AWSPENDING' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:2773/secretsmanager/get?secretId=test-secret&versionStage=AWSPENDING',
        expect.any(Object),
      );
    });

    test('should append both versionId and versionStage when set', async () => {
      mockFetch.mockResolvedValue(okSecretResponse());

      await secretFetcher.getSecretValue('test-secret', {
        versionId: '01234567-89ab-cdef-0123-456789abcdef',
        versionStage: 'AWSCURRENT',
      });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:2773/secretsmanager/get?secretId=test-secret&versionId=01234567-89ab-cdef-0123-456789abcdef&versionStage=AWSCURRENT',
        expect.any(Object),
      );
    });
  });

  describe('AWS_SESSION_TOKEN validation', () => {
    test('should throw when AWS_SESSION_TOKEN is unset', async () => {
      delete process.env[awsSessionTokenEnv];

      const error = await secretFetcher.getSecretValue('test-secret').catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(SecretFetcherSessionTokenError);
      expect(error).toMatchObject({
        message: expect.stringContaining('AWS_SESSION_TOKEN is not set'),
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    test('should throw when AWS_SESSION_TOKEN is blank', async () => {
      process.env[awsSessionTokenEnv] = '   ';

      const error = await secretFetcher.getSecretValue('test-secret').catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(SecretFetcherSessionTokenError);
      expect(error).toMatchObject({
        message: expect.stringContaining('AWS_SESSION_TOKEN is not set'),
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    test('should rethrow StrictEnvValidationError when AWS_SESSION_TOKEN is not a missing error', async () => {
      const validationError = new StrictEnvValidationError([
        {
          key: 'AWS_SESSION_TOKEN',
          message: 'Env AWS_SESSION_TOKEN: must be one of [expected]',
          kind: 'invalid_enum',
          raw: 'unexpected',
        },
      ]);
      const originalResolve = StrictEnvResolver.resolve;
      jest.spyOn(StrictEnvResolver, 'resolve').mockImplementation((key, spec?, options?) => {
        if (key === 'AWS_SESSION_TOKEN') {
          throw validationError;
        }
        return originalResolve.call(StrictEnvResolver, key, spec, options);
      });

      await expect(secretFetcher.getSecretValue('test-secret')).rejects.toBe(validationError);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    test('should rethrow when StrictEnvResolver fails with a non-validation error', async () => {
      const otherError = new Error('unexpected resolver failure');
      const originalResolve = StrictEnvResolver.resolve;
      jest.spyOn(StrictEnvResolver, 'resolve').mockImplementation((key, spec?, options?) => {
        if (key === 'AWS_SESSION_TOKEN') {
          throw otherError;
        }
        return originalResolve.call(StrictEnvResolver, key, spec, options);
      });

      await expect(secretFetcher.getSecretValue('test-secret')).rejects.toBe(otherError);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('extension HTTP port resolution', () => {
    test('should use PARAMETERS_SECRETS_EXTENSION_HTTP_PORT when extensionHttpPort is omitted', async () => {
      process.env[extensionHttpPortEnv] = '8080';
      mockFetch.mockResolvedValue(okSecretResponse());

      await secretFetcher.getSecretValue('test-secret');
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:8080/secretsmanager/get?secretId=test-secret',
        expect.any(Object),
      );
    });

    test('should default to port 2773 when extensionHttpPort and env are unset', async () => {
      mockFetch.mockResolvedValue(okSecretResponse());

      await secretFetcher.getSecretValue('test-secret');
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:2773/secretsmanager/get?secretId=test-secret',
        expect.any(Object),
      );
    });

    test('should prefer extensionHttpPort option over PARAMETERS_SECRETS_EXTENSION_HTTP_PORT', async () => {
      process.env[extensionHttpPortEnv] = '8080';
      mockFetch.mockResolvedValue(okSecretResponse());

      await secretFetcher.getSecretValue('test-secret', { extensionHttpPort: 9999 });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:9999/secretsmanager/get?secretId=test-secret',
        expect.any(Object),
      );
    });

    test('should throw when extension HTTP port is not numeric', async () => {
      const error = await secretFetcher.getSecretValue('test-secret', { extensionHttpPort: 'not-a-port' }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(SecretFetcherPortError);
      expect(error).toMatchObject({ message: 'Invalid extension HTTP port: must be a number' });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    test('should throw when extension HTTP port is out of range', async () => {
      const error = await secretFetcher.getSecretValue('test-secret', { extensionHttpPort: 70000 }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(SecretFetcherPortError);
      expect(error).toMatchObject({ message: 'Invalid extension HTTP port: must be between 1 and 65535' });
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('retry when the extension returns transient HTTP errors', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    test('should retry on 503 and succeed when the next response is OK', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 503,
          text: async () => 'Service Unavailable',
        })
        .mockResolvedValueOnce(okSecretResponse());

      const pending = secretFetcher.getSecretValue('test-secret', { retries: 2, baseBackoffMs: 10 });
      await jest.runAllTimersAsync();
      await expect(pending).resolves.toBe('plain-secret-value');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    test('should retry on 408 via defaultShouldRetry and succeed when the next response is OK', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 408,
          text: async () => 'Request Timeout',
        })
        .mockResolvedValueOnce(okSecretResponse());

      const pending = secretFetcher.getSecretValue('test-secret', { retries: 2, baseBackoffMs: 10 });
      await jest.runAllTimersAsync();
      await expect(pending).resolves.toBe('plain-secret-value');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    test('should retry on 400 when the body indicates the extension is not ready to serve traffic', async () => {
      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          text: async () => 'Extension not ready to serve traffic',
        })
        .mockResolvedValueOnce(okSecretResponse());

      const pending = secretFetcher.getSecretValue('test-secret', { retries: 2, baseBackoffMs: 10 });
      await jest.runAllTimersAsync();
      await expect(pending).resolves.toBe('plain-secret-value');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });

  test('should not retry on 404 and reject with FetchRetrierHttpError', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      text: async () => 'Not Found',
    });

    const err = await secretFetcher.getSecretValue('test-secret', { retries: 2 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FetchRetrierHttpError);
    expect(err).toMatchObject({ status: 404 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  describe('errors from fetch-retrier', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    test('should reject with FetchRetrierNetworkError after network failures are exhausted', async () => {
      const networkError = new TypeError('fetch failed');
      mockFetch.mockRejectedValue(networkError);

      const pending = secretFetcher.getSecretValue('test-secret', {
        retries: 2,
        baseBackoffMs: 10,
      });
      const assertion = expect(pending).rejects.toMatchObject({
        name: 'FetchRetrierNetworkError',
        cause: networkError,
      });
      await jest.runAllTimersAsync();
      await assertion;
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });
});
