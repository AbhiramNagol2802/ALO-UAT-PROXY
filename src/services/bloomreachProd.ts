import { randomUUID } from 'crypto';
import type { BrResponse } from '../types';

const BR_PROD_ENDPOINT = 'https://pathways.dxpapi.com/api/v2/widgets';

// UAT widget IDs currently used by product-service for ENV=uat.
const UAT_WIDGET_TO_PROD_WIDGET_ID: Record<string, string> = {
  // for testing purpose 'qa-widget' : 'qa-widget'
  // originally 'UAT_WIDGET_ID': 'PROD_WIDGET_ID',
  'mlmg2g6l': 'mlmg2g6l',
  '2l73gyxj': '2l73gyxj',
  'p9pvz3y9': 'p9pvz3y9',
};

type WidgetPathType = 'item' | 'global';

export async function callBloomreachProdWidget({
  widgetType,
  widgetId,
  query,
}: {
  widgetType: WidgetPathType;
  widgetId: string;
  query: {
    accountId?: string;
    domainKey?: string;
    requestId?: string;
    url?: string;
    refUrl?: string;
    brUid2?: string;
    rows?: string;
    userId?: string;
    fields?: string;
    filters?: string[];
    itemIds?: string;
    contextId?: string;
  };
}): Promise<BrResponse> {
  const config = getBloomreachConfig();
  const resolvedWidgetId = resolveProxyWidgetId(widgetId);
  const endpoint = `${BR_PROD_ENDPOINT}/${widgetType}/${encodeURIComponent(resolvedWidgetId)}`;
  const url = new URL(endpoint);

  url.searchParams.set('account_id', query.accountId?.trim() || config.accountId);
  url.searchParams.set('domain_key', query.domainKey?.trim() || config.domainKey);
  url.searchParams.set('request_id', query.requestId?.trim() || randomUUID());
  url.searchParams.set('url', query.url?.trim() || 'https://www.aloyoga.com');
  url.searchParams.set('ref_url', query.refUrl?.trim() || 'https://www.aloyoga.com');
  url.searchParams.set('rows', String(Math.max(1, Math.min(20, Number(query.rows ?? '5') || 5))));

  if (query.brUid2?.trim()) {
    url.searchParams.set('_br_uid_2', query.brUid2);
  } else {
    url.searchParams.set('_br_uid_2', `uid=${randomUUID()}:v=app:ts=0:hc=1`);
  }

  if (query.userId?.trim()) {
    url.searchParams.set('user_id', query.userId);
  }
  if (query.fields?.trim()) {
    url.searchParams.set('fields', query.fields);
  }
  for (const filter of query.filters ?? []) {
    if (filter.trim()) {
      url.searchParams.append('filter', filter);
    }
  }

  if (widgetType === 'item') {
    if (query.itemIds?.trim()) {
      url.searchParams.set('item_ids', query.itemIds);
    }
    if (query.contextId?.trim()) {
      url.searchParams.set('context_id', query.contextId);
    }
  }

  const headers: Record<string, string> = config.authKey ? { 'auth-key': config.authKey } : {};
  console.log(url.toString());
  const response = await fetch(url.toString(), {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(5000),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Bloomreach PROD API responded with status ${response.status}${body ? `: ${body}` : ''}`);
  }

  return response.json() as Promise<BrResponse>;
}

export function resolveProxyWidgetId(widgetId: string): string {
  const envMapping = parseWidgetIdMapping(process.env.BR_WIDGET_ID_MAP_JSON);
  return envMapping[widgetId] ?? UAT_WIDGET_TO_PROD_WIDGET_ID[widgetId] ?? widgetId;
}

function parseWidgetIdMapping(rawMapping: string | undefined): Record<string, string> {
  if (!rawMapping?.trim()) return {};
  try {
    const parsed = JSON.parse(rawMapping);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }

    const mapping: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof key === 'string' && typeof value === 'string' && key.trim() && value.trim()) {
        mapping[key] = value;
      }
    }
    return mapping;
  } catch {
    return {};
  }
}

function getBloomreachConfig(): { accountId: string; domainKey: string; authKey: string } {
  const accountId = (process.env.BR_ACCOUNT_ID ?? '7515').trim();
  const domainKey = (process.env.BR_DOMAIN_KEY ?? 'aloyoga').trim();
  const authKey = (process.env.BLOOMREACH_AUTH_KEY ?? '').trim();

  const isLocalRuntime = process.env.ENV === 'local' || process.env.NODE_ENV === 'development';
  if (!isLocalRuntime) {
    const missing = [
      !accountId && 'BR_ACCOUNT_ID',
      !domainKey && 'BR_DOMAIN_KEY',
      !authKey && 'BLOOMREACH_AUTH_KEY',
    ].filter(Boolean);

    if (missing.length > 0) {
      throw new Error(`Missing Bloomreach configuration: ${missing.join(', ')}`);
    }
  }

  return { accountId, domainKey, authKey };
}
