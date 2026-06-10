# ALO-UAT-PROXY

`ALO-UAT-PROXY` is a small Node.js Lambda-style proxy for Bloomreach widget requests in UAT.

It accepts Bloomreach-compatible `api/v2` widget requests, translates UAT product IDs to matching production product IDs, calls the production Bloomreach API, then translates returned production product IDs back to UAT product IDs before returning the response.

## What the project does

Request flow:

1. Receive a `GET /api/v2/widgets/:widgetType/:widgetId` request.
2. Read the incoming query parameters and repeated `filter` values.
3. Load a product mapping from either a local JSON file or S3.
4. Convert incoming UAT item IDs and context ID to production product IDs.
5. Resolve the production Bloomreach widget ID for the requested widget.
6. Call Bloomreach production.
7. Convert Bloomreach response product IDs back to UAT IDs and remove source products from the result.
8. Return the translated response.

This project does not expose GraphQL. For local development it exposes a simple HTTP server that wraps the Lambda handler.

## Local endpoints

- `GET /health`
- `GET /live`
- `GET /ready`
- `GET /api/v2/widgets/:widgetType/:widgetId`

Bloomreach-compatible request example (used by product-service):

```bash
curl -i 'http://localhost:4010/api/v2/widgets/item/dl4q8096?account_id=7515&domain_key=aloyoga&request_id=test-1&url=https%3A%2F%2Fuat.aloyoga.com&ref_url=https%3A%2F%2Fuat.aloyoga.com&_br_uid_2=uid%3Dabc%3Av%3Dapp%3Ats%3D0%3Ahc%3D1&rows=5&item_ids=100001&context_id=100001'
```

## Environment variables

The service reads these environment variables:

- `ENV`: runtime environment label. Local default is `local`.
- `HOST`: host interface for the local HTTP server. Usually `0.0.0.0`.
- `PORT`: local HTTP server port. Default is `4010`.
- `AWS_PROFILE`: AWS CLI profile used when the service needs to access S3 locally.
- `AWS_REGION`: AWS region for the S3 client.
- `LOCAL_MAPPING_FILE`: absolute path to a local mapping JSON file. When set, local runs use this file instead of S3.
- `S3_MAPPING_BUCKET`: S3 bucket containing the mapping file.
- `S3_MAPPING_KEY`: S3 object key for the mapping file.
- `BLOOMREACH_AUTH_KEY`: Bloomreach production auth key.
- `BR_ACCOUNT_ID`: Bloomreach account ID.
- `BR_DOMAIN_KEY`: Bloomreach domain key.
- `BR_MAX_ROWS`: optional maximum accepted `rows` value. Defaults to `20`.
- `BR_WIDGET_ID_MAP_JSON`: optional JSON map for widget ID translation from incoming widget IDs to production widget IDs.

Recommended local `.env` shape:

```dotenv
ENV=local
HOST=0.0.0.0
PORT=4010
AWS_PROFILE=your-aws-profile
AWS_REGION=us-east-1
LOCAL_MAPPING_FILE=/absolute/path/to/ALO-UAT-PROXY/local/product-mapping.json
S3_MAPPING_BUCKET=your-s3-bucket
S3_MAPPING_KEY=uat-to-prod-product-mapping.json
BLOOMREACH_AUTH_KEY=your-bloomreach-auth-key
BR_ACCOUNT_ID=7515
BR_DOMAIN_KEY=aloyoga
BR_MAX_ROWS=20
BR_WIDGET_ID_MAP_JSON={"dl4q8096":"r92kqek9","39rd1wjr":"o9gnkz7j","kl6p1v92":"1jwyxom9"}
```

Notes:

- `LOCAL_MAPPING_FILE` is the easiest option for local debugging.
- `LOCAL_MAPPING_FILE` only takes effect in local or development runtimes. Other runtimes always use S3.
- If `LOCAL_MAPPING_FILE` is unset, the service falls back to S3 using `S3_MAPPING_BUCKET` and `S3_MAPPING_KEY`.
- If `BLOOMREACH_AUTH_KEY` is missing or invalid, the widget request will fail when calling Bloomreach.
- Requests with `rows` outside `1..BR_MAX_ROWS` fail with `400` instead of being silently truncated.

## Product mapping object definition

The mapping file must be a JSON array of records.

Type definition:

```ts
type ProductMappingRecord = {
	handle: string;
	uatProductId: string;
	prodProductId: string;
};
```

Example:

```json
[
	{
		"handle": "w51150r-airbrush-low-rise-bootcut-legging-black",
		"uatProductId": "100001",
		"prodProductId": "7543957684398"
	}
]
```

Meaning:

- `handle`: shared product handle used for reference and debugging.
- `uatProductId`: product ID expected by UAT callers.
- `prodProductId`: matching product ID used for the production Bloomreach request.

## Run locally

### Prerequisites

- Node.js 22 or compatible local Node runtime
- npm
- Optional: Docker
- Optional: AWS CLI if you want to load mapping from S3

### Start without Docker

```bash
npm install
npm run debug
```

Or, if you want auto-restart while editing:

```bash
npm run dev
```

This starts the local HTTP wrapper from `src/local.ts` at `http://localhost:4010` and automatically loads `.env`.

### Start with Docker

```bash
docker compose up --build
```

## How to debug

Use the VS Code launch configuration `Debug ALO-UAT-PROXY local` from `.vscode/launch.json`.

Best breakpoint locations:

1. `src/local.ts`: inside `app.get('/api/v2/widgets/:widgetType/:widgetId', ...)` to inspect the incoming HTTP request and Lambda event shim.
2. `src/handler.ts`: first line inside `handler(...)` to inspect parsed request data.
3. `src/services/s3Mapping.ts`: `getUatToProdMapping()` to see whether local file or S3 is used.
4. `src/services/bloomreachProd.ts`: `callBloomreachProdWidget(...)` to inspect the outbound Bloomreach request.

Debug flow:

1. Start the debug configuration in VS Code.
2. Send a local `curl` request to `GET /api/v2/widgets/:widgetType/:widgetId`.
3. Step from `src/local.ts` into `src/handler.ts` and then into the mapping or Bloomreach service.

## AWS account access

If you want to load the mapping from S3 instead of `LOCAL_MAPPING_FILE`, you need local AWS credentials.

Typical setup:

1. Install AWS CLI.
2. Configure or refresh your AWS profile.
3. Set `AWS_PROFILE` in `.env` to the profile name you want to use.
4. Verify access before starting the app.

Useful commands:

```bash
aws configure list --profile your-aws-profile
aws sts get-caller-identity --profile your-aws-profile
aws s3 ls s3://your-s3-bucket --profile your-aws-profile --region us-east-1
```

If your team uses AWS SSO, the flow is usually:

```bash
aws sso login --profile your-aws-profile
aws sts get-caller-identity --profile your-aws-profile
```

Then update `.env`:

```dotenv
AWS_PROFILE=your-aws-profile
AWS_REGION=us-east-1
S3_MAPPING_BUCKET=your-s3-bucket
S3_MAPPING_KEY=your-mapping-key.json
```

If you want to force S3 usage locally, remove or unset `LOCAL_MAPPING_FILE`.

## What each TypeScript file does

- `src/local.ts`: local Express server used only for local HTTP testing and debugging.
- `src/handler.ts`: main Lambda-style request handler and widget translation flow.
- `src/types.ts`: shared request, response, and mapping type definitions.
- `src/services/s3Mapping.ts`: loads the mapping file from local disk or S3, validates it, and builds UAT-to-production lookup maps.
- `src/services/bloomreachProd.ts`: resolves widget IDs and performs the production Bloomreach API call.

## Useful commands

```bash
npm install
npm run typecheck
npm run dev
npm run debug
npm run docker:dev
npm run docker:down
```

## Additional documentation

- [Production scenarios](docs/production-scenarios.md): positive scenarios, negative scenarios, risk register, and prod-readiness test matrix.