import {
  SecretFetcherSessionTokenError,
  secretFetcher,
  type SessionTokenProvider,
} from '../src';

describe('sessionTokenProvider', () => {
  const mockFetch = jest.fn();
  const originalFetch = global.fetch;
  const awsSessionTokenEnv = 'AWS_SESSION_TOKEN';
  const tokenHeaderName = 'X-Aws-Parameters-Secrets-Token';

  beforeEach(() => {
    global.fetch = mockFetch;
    mockFetch.mockReset();
    process.env[awsSessionTokenEnv] = 'env-session-token';
  });

  afterEach(() => {
    global.fetch = originalFetch;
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

  const requestWithToken = (token: string) => {
    return expect.objectContaining({
      headers: {
        [tokenHeaderName]: token,
      },
    });
  };

  test('should send AWS_SESSION_TOKEN when sessionTokenProvider is omitted', async () => {
    mockFetch.mockResolvedValue(okSecretResponse());

    await secretFetcher.getSecretValue('test-secret');

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:2773/secretsmanager/get?secretId=test-secret',
      requestWithToken('env-session-token'),
    );
  });

  test('should send the token from sessionTokenProvider and ignore AWS_SESSION_TOKEN', async () => {
    mockFetch.mockResolvedValue(okSecretResponse());

    await secretFetcher.getSecretValue('test-secret', {
      sessionTokenProvider: () => 'provider-session-token',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:2773/secretsmanager/get?secretId=test-secret',
      requestWithToken('provider-session-token'),
    );
  });

  test('should accept an async sessionTokenProvider when AWS_SESSION_TOKEN is unset', async () => {
    delete process.env[awsSessionTokenEnv];
    mockFetch.mockResolvedValue(okSecretResponse());

    const result = await secretFetcher.getSecretValue('test-secret', {
      sessionTokenProvider: async () => 'async-session-token',
    });

    expect(result).toBe('plain-secret-value');
    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:2773/secretsmanager/get?secretId=test-secret',
      requestWithToken('async-session-token'),
    );
  });

  test('should trim a sessionTokenProvider result', async () => {
    mockFetch.mockResolvedValue(okSecretResponse());

    await secretFetcher.getSecretValue('test-secret', {
      sessionTokenProvider: () => '  provider-session-token  ',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:2773/secretsmanager/get?secretId=test-secret',
      requestWithToken('provider-session-token'),
    );
  });

  test('should call sessionTokenProvider on every getSecretValue', async () => {
    const sessionTokenProvider = jest.fn()
      .mockResolvedValueOnce('token-one')
      .mockResolvedValueOnce('token-two');
    mockFetch.mockResolvedValue(okSecretResponse());

    await secretFetcher.getSecretValue('test-secret', { sessionTokenProvider });
    await secretFetcher.getSecretValue('test-secret', { sessionTokenProvider });

    expect(sessionTokenProvider).toHaveBeenCalledTimes(2);
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'http://localhost:2773/secretsmanager/get?secretId=test-secret',
      requestWithToken('token-one'),
    );
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      'http://localhost:2773/secretsmanager/get?secretId=test-secret',
      requestWithToken('token-two'),
    );
  });

  test.each([
    { label: 'empty', token: '' },
    { label: 'whitespace', token: '   ' },
  ])('should throw when sessionTokenProvider returns $label', async ({ token }) => {
    const error = await secretFetcher.getSecretValue('test-secret', {
      sessionTokenProvider: () => token,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(SecretFetcherSessionTokenError);
    expect(error).toMatchObject({
      message: 'sessionTokenProvider returned a blank session token',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  test.each([
    { label: 'a number', value: 1 },
    { label: 'null', value: null },
    { label: 'undefined', value: undefined },
  ])('should throw when sessionTokenProvider returns $label', async ({ value }) => {
    // SessionTokenProvider returns string | Promise<string>.
    // A non-string result locks the runtime rejection when a provider breaks that contract.
    const sessionTokenProvider = (() => value) as unknown as SessionTokenProvider;

    const error = await secretFetcher.getSecretValue('test-secret', {
      sessionTokenProvider,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(SecretFetcherSessionTokenError);
    expect(error).toMatchObject({
      message: 'sessionTokenProvider must return a string',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  test('should propagate an exception from sessionTokenProvider', async () => {
    const providerError = new Error('credential provider failed');

    await expect(secretFetcher.getSecretValue('test-secret', {
      sessionTokenProvider: () => {
        throw providerError;
      },
    })).rejects.toBe(providerError);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
