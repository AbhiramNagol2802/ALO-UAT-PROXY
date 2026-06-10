export type WidgetType = 'item' | 'global';

export function isWidgetType(value: string): value is WidgetType {
  return value === 'item' || value === 'global';
}

export function getWidgetTypeFromPath(path: string): WidgetType | undefined {
  const match = path.match(/\/api\/v2\/widgets\/([^/]+)\//);
  if (!match) return undefined;

  return isWidgetType(match[1]) ? match[1] : undefined;
}
