// ---------------------------------------------------------------------------
// Bloomreach Pathways API response shapes (partial — only what we use)
// ---------------------------------------------------------------------------
export interface BrDoc {
  pid?: string;
  [key: string]: unknown;
}

export interface BrResponsePayload {
  start?: number;
  rows?: number;
  docs?: BrDoc[];
}

export interface BrWidgetMetadata {
  rid?: string;
  id?: string;
  type?: string;
  name?: string;
  description?: string;
}

export interface BrResponseMetadata {
  personalized_results?: boolean;
  fallback?: string;
}

export interface BrMetadata {
  widget?: BrWidgetMetadata;
  response?: BrResponseMetadata;
}

export interface BrResponse {
  response?: BrResponsePayload;
  metadata?: BrMetadata;
  [key: string]: unknown;
}

export interface ProductMappingRecord {
  handle: string;
  uatProductId: string;
  prodProductId: string;
}
