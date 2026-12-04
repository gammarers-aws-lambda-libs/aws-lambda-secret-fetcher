import { secretFetcher } from '../src';

describe('retry when the extension returns transient HTTP errors', () => {
  const mockFetch = jest.fn();
  const originalFetch = global.fetch;
  const extensionHttpPortEnv = 'PARAMETERS_SECRETS_EXTENSION_HTTP_PORT';
  const awsSessionTokenEnv = 'AWS_SESSION_TOKEN';

  beforeEach(() => {
    global.fetch = mockFetch;
    mockFetch.mockReset();
    delete process.env[extensionHttpPortEnv];
    process.env[awsSessionTokenEnv] = 'test-session-token';
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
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
