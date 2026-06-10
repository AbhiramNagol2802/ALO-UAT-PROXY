import type { APIGatewayEvent, APIGatewayProxyResult, Context } from 'aws-lambda';
import { Logger } from '@aws-lambda-powertools/logger';
import { getUatToProdMapping, buildProdToUatMapping } from './services/s3Mapping';
import { callBloomreachProdWidget } from './services/bloomreachProd';
import type { BrDoc } from './types';
import { RequestValidationError } from './errors';
import { getWidgetTypeFromPath, type WidgetType } from './widgetRoute';

const logger = new Logger({ serviceName: 'ALO-UAT-PROXY' });

/**
 * Lambda handler for the Bloomreach-compatible widget proxy.
 */
export async function handler(event: APIGatewayEvent, _context: Context): Promise<APIGatewayProxyResult> {
  try {
    const path = event.path ?? '';
    const widgetType = event.pathParameters?.widgetType ?? getWidgetTypeFromPath(path);
    const pathWidgetId = event.pathParameters?.widgetId ?? getWidgetIdFromPath(path);

    if ((widgetType === 'item' || widgetType === 'global') && pathWidgetId) {
      return await handleBloomreachWidgetProxy(event, widgetType, pathWidgetId);
    }

    return jsonResponse(404, { error: 'route not found' });
  } catch (error) {
    if (error instanceof RequestValidationError) {
      return jsonResponse(400, { error: error.message });
    }

    logger.error('UAT BR proxy handler error', {
      error: error instanceof Error ? error.message : String(error),
    });
    return jsonResponse(500, {
      error: error instanceof Error ? error.message : 'Internal server error',
    });
  }
}

async function handleBloomreachWidgetProxy(
  event: APIGatewayEvent,
  widgetType: WidgetType,
  widgetId: string,
): Promise<APIGatewayProxyResult> {
  const query = event.queryStringParameters ?? {};
  const uatToProd = await getUatToProdMapping();
  const prodToUat = buildProdToUatMapping(uatToProd);

  const sourceUatItemIds = (query.item_ids ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  const translatedProdItemIds = sourceUatItemIds
    .map((id) => uatToProd.get(id))
    .filter((id): id is string => Boolean(id));

  if (widgetType === 'item' && translatedProdItemIds.length === 0) {
    return jsonResponse(404, { error: 'item_ids mapping not found' });
  }

  const translatedContextId = query.context_id ? uatToProd.get(query.context_id) : undefined;

  const brResponse = await callBloomreachProdWidget({
    widgetType,
    widgetId,
    query: {
      accountId: query.account_id,
      domainKey: query.domain_key,
      requestId: query.request_id,
      url: query.url,
      refUrl: query.ref_url,
      brUid2: query._br_uid_2,
      rows: query.rows,
      userId: query.user_id,
      fields: query.fields,
      filters: toFilterArray(event),
      itemIds: translatedProdItemIds.join(','),
      contextId: translatedContextId,
    },
  });

  if (brResponse.response?.docs) {
    const sourceSet = new Set(sourceUatItemIds);
    const translatedDocs: BrDoc[] = [];
    for (const doc of brResponse.response.docs) {
      if (typeof doc.pid !== 'string' || doc.pid.length === 0) {
        continue;
      }

      const uatPid = prodToUat.get(doc.pid);
      if (!uatPid || (widgetType === 'item' && !sourceSet.has(uatPid))) {
        continue;
      }

      translatedDocs.push({ ...doc, pid: uatPid });
    }

    brResponse.response.docs = translatedDocs;
  }

  return jsonResponse(200, brResponse);
}

function getWidgetIdFromPath(path: string): string | undefined {
  const match = path.match(/\/api\/v2\/widgets\/(?:item|global)\/([^/]+)/);
  return match?.[1];
}

function toFilterArray(event: APIGatewayEvent): string[] {
  const fromMulti = event.multiValueQueryStringParameters?.filter;
  if (fromMulti && fromMulti.length > 0) return fromMulti.filter(Boolean);

  const single = event.queryStringParameters?.filter;
  return single ? [single] : [];
}

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResult {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}
