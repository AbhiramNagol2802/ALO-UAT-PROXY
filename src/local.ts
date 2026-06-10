import express from 'express';
import type { APIGatewayEvent, Context } from 'aws-lambda';
import { handler } from './handler';
import { isWidgetType } from './widgetRoute';

const app = express();
app.use(express.json());

app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true, service: 'ALO-UAT-PROXY' });
});

app.get('/live', (_req, res) => {
  res.status(200).json({ ok: true, service: 'ALO-UAT-PROXY' });
});

app.get('/ready', (_req, res) => {
  res.status(200).json({ ok: true, service: 'ALO-UAT-PROXY' });
});

app.get('/api/v2/widgets/:widgetType/:widgetId', async (req, res) => {
  const widgetType = req.params.widgetType;
  if (!isWidgetType(widgetType)) {
    res.status(400).json({ error: 'widgetType must be item or global' });
    return;
  }

  const queryEntries = Object.entries(req.query);
  const queryStringParameters = Object.fromEntries(
    queryEntries.map(([key, value]) => [key, Array.isArray(value) ? String(value[0]) : String(value)]),
  );
  const multiValueFilters = req.query.filter;

  const event: APIGatewayEvent = {
    body: null,
    headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])),
    httpMethod: 'GET',
    isBase64Encoded: false,
    multiValueHeaders: {},
    multiValueQueryStringParameters: {
      ...(Array.isArray(multiValueFilters)
        ? { filter: multiValueFilters.map((i) => String(i)) }
        : typeof multiValueFilters === 'string'
          ? { filter: [multiValueFilters] }
          : {}),
    },
    path: `/api/v2/widgets/${widgetType}/${req.params.widgetId}`,
    pathParameters: {
      widgetType,
      widgetId: req.params.widgetId,
    },
    queryStringParameters,
    requestContext: {
      accountId: 'local',
      apiId: 'local',
      authorizer: undefined,
      protocol: 'HTTP/1.1',
      httpMethod: 'GET',
      identity: {
        accessKey: null,
        accountId: null,
        apiKey: null,
        apiKeyId: null,
        caller: null,
        clientCert: null,
        cognitoAuthenticationProvider: null,
        cognitoAuthenticationType: null,
        cognitoIdentityId: null,
        cognitoIdentityPoolId: null,
        principalOrgId: null,
        sourceIp: req.ip ?? '127.0.0.1',
        user: null,
        userAgent: req.get('user-agent') ?? null,
        userArn: null,
      },
      path: `/api/v2/widgets/${widgetType}/${req.params.widgetId}`,
      stage: 'local',
      requestId: 'local-request-id',
      requestTimeEpoch: Date.now(),
      resourceId: 'local-resource',
      resourcePath: '/api/v2/widgets/{widgetType}/{widgetId}',
    },
    resource: '/api/v2/widgets/{widgetType}/{widgetId}',
    stageVariables: null,
  };

  const lambdaContext = { functionName: 'ALO-UAT-PROXY-local' } as Context;
  const response = await handler(event, lambdaContext);

  res.status(response.statusCode).set(response.headers ?? {}).send(response.body);
});

const host = process.env.HOST ?? '0.0.0.0';
const port = Number(process.env.PORT ?? 4010);
app.listen(port, host, () => {
  console.log(`ALO-UAT-PROXY local server listening on http://${host}:${port}`);
});
