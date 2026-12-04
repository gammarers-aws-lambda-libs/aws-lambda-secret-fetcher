import { secretFetcher } from '../src';

describe('version query parameters', () => {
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
