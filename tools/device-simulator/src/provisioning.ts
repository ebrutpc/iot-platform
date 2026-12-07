/** Sends one GraphQL operation and returns its `data`. */
export type GraphqlRequest = (
  query: string,
  variables?: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

export interface ProvisionedDevice {
  readonly sensorId: string;
  readonly username: string;
  readonly password: string;
  readonly brokerUrl: string;
  readonly topics: {
    readonly telemetry: string;
    readonly heartbeat: string;
    readonly status: string;
  };
}

interface DevicePage {
  devices: {
    nodes: { id: string; sensorId: string }[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
}

const LIST_DEVICES = `query ($after: String) {
  devices(first: 100, after: $after) { nodes { id sensorId } pageInfo { hasNextPage endCursor } }
}`;
const REGISTER_DEVICE = `mutation ($input: RegisterDeviceInput!) {
  registerDevice(input: $input) { id sensorId }
}`;
const ISSUE_CREDENTIALS = `mutation ($deviceId: ID!) {
  issueDeviceCredentials(deviceId: $deviceId) {
    username password brokerUrl topics { telemetry heartbeat status }
  }
}`;
const LOGIN = `mutation ($input: LoginInput!) { login(input: $input) { accessToken } }`;

/**
 * Makes sure `<prefix>_01 … <prefix>_NN` exist and issues each fresh broker
 * credentials (issuing rotates the password, so reruns stay possible).
 */
export async function provisionDevices(
  request: GraphqlRequest,
  options: { prefix: string; count: number; tenantId?: string },
): Promise<ProvisionedDevice[]> {
  const existing = await listDevices(request);
  const devices: ProvisionedDevice[] = [];
  for (let n = 1; n <= options.count; n++) {
    const sensorId = `${options.prefix}_${String(n).padStart(2, '0')}`;
    const id = existing.get(sensorId) ?? (await register(request, sensorId, options.tenantId));
    const data = await request(ISSUE_CREDENTIALS, { deviceId: id });
    const credentials = data.issueDeviceCredentials as Omit<ProvisionedDevice, 'sensorId'>;
    devices.push({
      sensorId,
      username: credentials.username,
      password: credentials.password,
      brokerUrl: credentials.brokerUrl,
      topics: credentials.topics,
    });
  }
  return devices;
}

async function listDevices(request: GraphqlRequest): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  let after: string | null = null;
  do {
    const { devices } = (await request(LIST_DEVICES, { after })) as unknown as DevicePage;
    for (const node of devices.nodes) ids.set(node.sensorId, node.id);
    after = devices.pageInfo.hasNextPage ? devices.pageInfo.endCursor : null;
  } while (after);
  return ids;
}

async function register(request: GraphqlRequest, sensorId: string, tenantId?: string) {
  const input = { sensorId, name: `Simulated ${sensorId}`, ...(tenantId ? { tenantId } : {}) };
  const data = await request(REGISTER_DEVICE, { input });
  return (data.registerDevice as { id: string }).id;
}

/** A fetch-based client; logs in once and sends the access token afterwards. */
export async function connectToApi(
  apiUrl: string,
  login: { email: string; password: string },
): Promise<GraphqlRequest> {
  let token: string | undefined;
  const request: GraphqlRequest = async (query, variables = {}) => {
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ query, variables }),
    });
    const body = (await response.json()) as {
      data?: Record<string, unknown> | null;
      errors?: { message: string }[];
    };
    if (body.errors?.length || !body.data) {
      throw new Error(
        `GraphQL: ${body.errors?.map((e) => e.message).join('; ') ?? response.status}`,
      );
    }
    return body.data;
  };
  const data = await request(LOGIN, { input: { email: login.email, password: login.password } });
  token = (data.login as { accessToken: string }).accessToken;
  return request;
}
