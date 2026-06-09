# Production Scenarios

This document captures the happypath and edgecases for the `uat-br-proxy` production setup, along with a risk register and a production-readiness test matrix.

## Recommendation API Benchmark

Use this as the caller contract for other services.

- Method: `GET`
- Path: `/recommendations`
- Query params: `productId` required, `recommendationScheme` required, `first` optional and clamped to `1..20` with default `5`
- Supported schemes: `si_model`, `ymal_model`, `pgw_model`, `similar_items_2021_a`, `ymal_2021_a`, `pgw_2021_a`
- Example local call: `curl -i 'http://localhost:4010/recommendations?productId=100001&first=5&recommendationScheme=si_model'`
- Example service call: `curl -i 'https://<host>/recommendations?productId=100001&first=5&recommendationScheme=similar_items_2021_a'`
- `200 OK` benchmark response:

```json
{"response":{"numFound":190,"start":0,"docs":[{"pid":"uat-100002"},{"pid":"uat-100006"}]},"metadata":{"widget":{"id":"r92kqek9","name":"Similar Items","type":"mlt","rid":"<request-id>"},"response":{"personalized_results":false,"fallback":"","recall":"pure"},"query":{}}}
```

- Success rules: returned `docs[].pid` values must be UAT IDs, the source `productId` must not be returned, unmapped Bloomreach docs are dropped
- `400 Bad Request` examples: `{"error":"productId is required"}`, `{"error":"first must be a valid number"}`, `{"error":"recommendationScheme is invalid"}`
- `404 Not Found` example: `{"error":"productId mapping not found"}`
- `500 Internal Server Error` example: `{"error":"<runtime or dependency error message>"}`
- Typical `500` causes: Bloomreach timeout or non-`2xx`, S3 mapping misconfiguration, malformed mapping file, missing non-local Bloomreach config
- Consumer guidance: treat `200` as success, `400` as caller bug and do not retry, `404` as mapping/data issue, and `500` as transient dependency/service failure with fallback or bounded retry

## Tested Requests And Responses

Test date: `2026-06-08`

Successful and validation scenarios were tested against `http://127.0.0.1:4012` with `LOCAL_MAPPING_FILE` set to `local/product-mapping.json`. The `500` scenario was tested against `http://127.0.0.1:4014` with `LOCAL_MAPPING_FILE`, `S3_MAPPING_BUCKET`, and `S3_MAPPING_KEY` set to empty strings.

### 1. Valid request

Request:

```bash
curl -i 'http://127.0.0.1:4012/recommendations?productId=100001&first=5&recommendationScheme=si_model'
```

Observed response body:

```json
{"response":{"numFound":190,"start":0,"docs":[{"pid":"uat-100002"},{"pid":"uat-100006"},{"pid":"uat-100003"},{"pid":"uat-100004"},{"pid":"uat-100005"}]},"metadata":{"widget":{"id":"r92kqek9","name":"Similar Items ","description":"","type":"mlt","rid":"61b27499-3e6c-458e-b09d-a0e490f7b120"},"response":{"personalized_results":false,"fallback":"","recall":"pure"},"query":{}}}
```

### 2. Valid request with `first` omitted

Request:

```bash
curl -i 'http://127.0.0.1:4012/recommendations?productId=100001&recommendationScheme=si_model'
```

Observed response body:

```json
{"response":{"numFound":190,"start":0,"docs":[{"pid":"uat-100002"},{"pid":"uat-100006"},{"pid":"uat-100003"},{"pid":"uat-100004"},{"pid":"uat-100005"}]},"metadata":{"widget":{"id":"r92kqek9","name":"Similar Items ","description":"","type":"mlt","rid":"ac6c68cb-c94b-41bb-b3bb-642b502dc4c8"},"response":{"personalized_results":false,"fallback":"","recall":"pure"},"query":{}}}
```

### 3. Missing `productId`

Request:

```bash
curl -i 'http://127.0.0.1:4012/recommendations?recommendationScheme=si_model&first=5'
```

Observed response body:

```json
{"error":"productId is required"}
```

### 4. Invalid `first`

Request:

```bash
curl -i 'http://127.0.0.1:4012/recommendations?productId=100001&first=abc&recommendationScheme=si_model'
```

Observed response body:

```json
{"error":"first must be a valid number"}
```

### 5. Invalid `recommendationScheme`

Request:

```bash
curl -i 'http://127.0.0.1:4012/recommendations?productId=100001&first=5&recommendationScheme=unknown_scheme'
```

Observed response body:

```json
{"error":"recommendationScheme is invalid"}
```

### 6. Missing UAT-to-PROD mapping

Request:

```bash
curl -i 'http://127.0.0.1:4012/recommendations?productId=missing-product&first=5&recommendationScheme=si_model'
```

Observed response body:

```json
{"error":"productId mapping not found"}
```

### 7. Internal error due to missing mapping configuration

Request:

```bash
curl -i 'http://127.0.0.1:4014/recommendations?productId=100001&first=5&recommendationScheme=si_model'
```

Observed response body:

```json
{"error":"S3_MAPPING_BUCKET env var is not set"}
```

### 8. High `first` value

Request:

```bash
curl -i 'http://127.0.0.1:4012/recommendations?productId=100001&first=25&recommendationScheme=si_model'
```

Observed response body:

```json
{"response":{"numFound":190,"start":0,"docs":[{"pid":"uat-100002"},{"pid":"uat-100006"},{"pid":"uat-100003"},{"pid":"uat-100004"},{"pid":"uat-100005"}]},"metadata":{"widget":{"id":"r92kqek9","name":"Similar Items ","description":"","type":"mlt","rid":"e65a1e49-00e7-4dd2-92a2-f4655e6b48de"},"response":{"personalized_results":false,"fallback":"","recall":"pure"},"query":{}}}
```

This response remained successful, which is consistent with the service contract that clamps `first` to the supported range before calling Bloomreach.

## Happypath

These are the scenarios where the production setup behaves as intended.

| Scenario | Expected outcome | Notes |
| --- | --- | --- |
| Valid `productId`, valid `recommendationScheme`, valid mapping entry, healthy Bloomreach dependency | `200` response with translated UAT recommendation IDs | Core happy path |
| Valid request where Bloomreach returns the source product in results | Source product is removed from final `docs` | Handled in response translation |
| Valid request where Bloomreach returns docs mapped back to UAT IDs | Returned `pid` values are UAT product IDs, not PROD IDs | Prevents ID leakage |
| Valid request with `first` omitted | Defaults to `5` | Request remains successful |
| Valid request with `first` greater than `20` | Request succeeds with limit clamped to `20` | Behavior should be documented for callers |
| Valid request with `first` less than `1` but numeric | Request succeeds with limit clamped to `1` | Caller intent may differ, but the service stays functional |
| Valid production deployment with correct Bloomreach env vars | Outbound request uses configured account, domain, and auth key | Config validated before request |
| Valid production deployment with healthy S3 mapping access | Mapping loads and is cached for 5 minutes | Reduces repeated S3 fetches |
| Valid request where Bloomreach returns some docs without usable `pid` values and others with valid mapped IDs | Unusable docs are dropped, valid mapped docs are returned | Fails closed for unmapped data |

## Negative Scenarios

These are the known failure or degraded-behavior paths for production.

### Critical

| Scenario | Current behavior | Risk |
| --- | --- | --- |
| Bloomreach API is unavailable, times out, or returns `401`, `403`, or `5xx` | Request fails with `500` | Hard dependency outage |
| S3 mapping bucket is missing, inaccessible, or misconfigured | Request fails with `500` | Mapping load is a hard dependency |
| S3 object is missing, empty, malformed, or unreadable | Request fails with `500` | No fallback path |

### High

| Scenario | Current behavior | Risk |
| --- | --- | --- |
| Mapping is stale after a recent update | Warm runtime may serve old mapping for up to 5 minutes | Wrong product translations during cache window |
| Widget IDs drift from caller configuration or Bloomreach configuration | Request may fail with `400` for unknown scheme or return wrong recommendation set | Config drift across systems |
| Bloomreach returns docs with missing or unmapped `pid` values | Docs are dropped | Safer than leaking PROD IDs, but recommendation count may shrink |
| Source `productId` is missing from the UAT to PROD mapping | Request fails with `404` | Missing mapping is now explicit instead of silently using raw IDs |

### Medium

| Scenario | Current behavior | Risk |
| --- | --- | --- |
| Caller passes invalid `first` such as `abc` | Request fails with `400` | Input validation failure |
| Caller passes extreme numeric `first` values | Value is clamped to `1..20` | Behavior may differ from caller expectations |
| Required Bloomreach env vars are absent in non-local runtime | Request fails before outbound call | Safer failure mode, but still deployment-blocking |
| No circuit breaker, retry, or degraded-response mode exists | Single downstream blip can fail requests | Lower operational resilience |

## Severity-Ranked Risk Register

1. `Critical`: Bloomreach dependency failure still causes full request failure because there is no retry, circuit breaker, or degraded response path.
2. `Critical`: S3 mapping load is a hard dependency in production. Bucket, key, IAM, region, or object-shape issues all become request failures.
3. `High`: Mapping freshness is eventual because the runtime caches mappings for 5 minutes.
4. `High`: Cross-system widget configuration drift remains possible because widget IDs are hardcoded in the service.
5. `High`: Bloomreach docs without valid reverse mappings are dropped, which is safe but can reduce recommendation coverage.
6. `Medium`: `first` is only partially validated and then clamped, so caller expectations can diverge from service behavior.
7. `Medium`: Production still depends on correct runtime env injection for Bloomreach credentials and routing config.
8. `Medium`: The service still lacks resilience features such as retries, startup health preflight, and downstream-failure fallback behavior.

## Production-Readiness Test Matrix

| Scenario | Expected result | Priority |
| --- | --- | --- |
| Unknown `recommendationScheme` | `400` and no Bloomreach call | P0 |
| Source `productId` missing from mapping | `404` and no Bloomreach call | P0 |
| Mapping contains duplicate `uatProductId` or `prodProductId` | Fail with explicit mapping validation error | P0 |
| Mapping contains blank fields or malformed JSON | Fail with explicit validation error | P0 |
| Missing non-local `BLOOMREACH_AUTH_KEY`, `BR_ACCOUNT_ID`, or `BR_DOMAIN_KEY` | Fail before outbound request | P0 |
| S3 access denied, missing object, or wrong region | `500` with clear logs | P0 |
| Bloomreach returns `401`, `403`, or `5xx` | `500` with error details logged | P0 |
| Bloomreach request exceeds 5 seconds | `500` timeout failure | P0 |
| Bloomreach doc lacks `pid` | Doc is dropped | P1 |
| Bloomreach doc has unmapped PROD `pid` | Doc is dropped and no PROD ID leaks | P1 |
| Bloomreach response includes the source product | Source product is removed from final `docs` | P1 |
| `first=abc` | `400` | P1 |
| `first=0`, negative, float, or `>20` | Confirm clamp behavior matches consumer contract | P1 |
| Fresh mapping deployed while runtime remains warm | Confirm stale-cache window is operationally acceptable | P1 |
| Widget ID config drift between caller and proxy | Detect mismatch in pre-prod smoke test | P1 |

## Implemented Hardening Changes

The current codebase already includes the following hardening changes:

- Unknown `recommendationScheme` values fail closed with `400` instead of returning a silent empty success response.
- Missing UAT to PROD source mappings fail with `404` instead of calling Bloomreach with raw IDs.
- Bloomreach docs without a reversible UAT mapping are dropped instead of leaking PROD product IDs.
- Mapping validation rejects blank fields and duplicate UAT or PROD mappings.
- Non-local Bloomreach calls validate required configuration before attempting the outbound request.

## Recommended Next Steps

- Add automated tests for the `P0` and `P1` scenarios in this document.
- Add a deployment preflight check for S3 access and Bloomreach configuration.
- Consider retries with bounded backoff for transient Bloomreach failures.
- Decide whether stale-cache tolerance is acceptable or whether cache invalidation is required.