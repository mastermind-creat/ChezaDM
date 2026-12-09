let _apiBase = '';

export function setApiBase(url: string): void {
  _apiBase = url;
}

export function getApiBase(): string {
  return _apiBase;
}
