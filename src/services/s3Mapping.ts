import { readFile } from 'fs/promises';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import type { ProductMappingRecord } from '../types';

const s3Client = new S3Client({ region: process.env.AWS_REGION ?? 'us-east-1' });

// Simple in-memory cache — refreshed every 5 minutes. Lambda instances are
// long-lived enough for this to be worthwhile.
let cachedMapping: Map<string, string> | null = null;
let cachedMappingSource: string | null = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

type MappingSource =
  | { kind: 'local'; cacheKey: string; filePath: string }
  | { kind: 's3'; cacheKey: string; bucket: string; key: string };

export async function getUatToProdMapping(): Promise<Map<string, string>> {
  const now = Date.now();
  const source = resolveMappingSource();

  if (cachedMapping && cachedMappingSource === source.cacheKey && now - cacheTimestamp < CACHE_TTL_MS) {
    return cachedMapping;
  }

  cachedMapping =
    source.kind === 'local'
      ? await loadMappingFromLocalFile(source.filePath)
      : await loadMappingFromS3(source.bucket, source.key);
  cachedMappingSource = source.cacheKey;
  cacheTimestamp = now;
  return cachedMapping;
}

function resolveMappingSource(): MappingSource {
  const localMappingFile = process.env.LOCAL_MAPPING_FILE?.trim();
  if (localMappingFile && isLocalRuntime()) {
    return {
      kind: 'local',
      filePath: localMappingFile,
      cacheKey: `local:${localMappingFile}`,
    };
  }

  const bucket = process.env.S3_MAPPING_BUCKET?.trim();
  if (!bucket) throw new Error('S3_MAPPING_BUCKET env var is not set');

  const key = (process.env.S3_MAPPING_KEY ?? 'uat-to-prod-product-mapping.json').trim() || 'uat-to-prod-product-mapping.json';

  return {
    kind: 's3',
    bucket,
    key,
    cacheKey: `s3:${bucket}/${key}`,
  };
}

function isLocalRuntime(): boolean {
  return process.env.ENV === 'local' || process.env.NODE_ENV === 'development';
}

async function loadMappingFromS3(bucket: string, key: string): Promise<Map<string, string>> {
  const output = await s3Client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!output.Body) throw new Error(`S3 object ${bucket}/${key} has no body`);

  return parseMappingJson(await output.Body.transformToString());
}

async function loadMappingFromLocalFile(filePath: string): Promise<Map<string, string>> {
  const raw = await readFile(filePath, 'utf-8');
  return parseMappingJson(raw);
}

function parseMappingJson(raw: string): Map<string, string> {
  const parsed = JSON.parse(raw) as unknown;

  if (!Array.isArray(parsed)) {
    throw new Error('Mapping file must be a JSON array of { handle, uatProductId, prodProductId } records');
  }

  const records = parsed as ProductMappingRecord[];
  const mapping = new Map<string, string>();
  const seenProdIds = new Map<string, string>();

  for (const record of records) {
    if (
      !record ||
      typeof record.handle !== 'string' ||
      typeof record.uatProductId !== 'string' ||
      typeof record.prodProductId !== 'string' ||
      !record.handle.trim() ||
      !record.uatProductId.trim() ||
      !record.prodProductId.trim()
    ) {
      throw new Error('Each mapping record must contain non-empty string handle, uatProductId, and prodProductId fields');
    }

    const existingProdId = mapping.get(record.uatProductId);
    if (existingProdId && existingProdId !== record.prodProductId) {
      throw new Error(`Duplicate uatProductId mapping found for ${record.uatProductId}`);
    }

    const existingUatId = seenProdIds.get(record.prodProductId);
    if (existingUatId && existingUatId !== record.uatProductId) {
      throw new Error(
        `Duplicate prodProductId mapping found for ${record.prodProductId} (${existingUatId}, ${record.uatProductId})`,
      );
    }

    mapping.set(record.uatProductId, record.prodProductId);
    seenProdIds.set(record.prodProductId, record.uatProductId);
  }

  return mapping;
}

/**
 * Inverts the mapping so we can translate PROD product IDs back to UAT IDs
 * when processing the Bloomreach response.
 */
export function buildProdToUatMapping(uatToProd: Map<string, string>): Map<string, string> {
  const prodToUat = new Map<string, string>();
  for (const [uatId, prodId] of uatToProd.entries()) {
    const existingUatId = prodToUat.get(prodId);
    if (existingUatId && existingUatId !== uatId) {
      throw new Error(`Duplicate prodProductId mapping found for ${prodId} (${existingUatId}, ${uatId})`);
    }
    prodToUat.set(prodId, uatId);
  }
  return prodToUat;
}
