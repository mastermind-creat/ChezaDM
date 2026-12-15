export function stripMarkdownFormatting(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, (_, code: string) => code.trim())
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[\-\*\+]\s+/gm, '• ')
    .replace(/(\*\*\*|___)(?!\s)([^\n]+?)(?<!\s)\1/g, '$2')
    .replace(/(\*\*|__)(?!\s)([^\n]+?)(?<!\s)\1/g, '$2')
    .replace(/~~(?!\s)([^\n]+?)(?<!\s)~~/g, '$1')
    .replace(/\*(?!\s)([^*\n]+?)(?<!\s)\*/g, '$1')
    .replace(/(^|[^a-zA-Z0-9])_(?!\s)([^_\n]+?)(?<!\s)_(?![a-zA-Z0-9])/g, '$1$2')
    .replace(/\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
