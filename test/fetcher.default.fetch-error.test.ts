import { secretFetcher } from '../src';

describe('errors from fetch-retrier', () => {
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
