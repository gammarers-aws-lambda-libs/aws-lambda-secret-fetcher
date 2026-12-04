import { SecretFetcherPortError, secretFetcher } from '../src';

describe('extension HTTP port resolution', () => {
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
