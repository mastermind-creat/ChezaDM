import React from 'react';
import { Linking, Text, type TextStyle } from 'react-native';
import { sanitizeExternalUrl } from '@shared/utils/safeUrl';

export { stripMarkdownFormatting } from '@shared/utils/richText';

const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"'`]+|(?<![a-zA-Z0-9._-])@[a-zA-Z0-9._-]{2,24}|(\*\*\*|___)(?!\s)[^\n]+?(?<!\s)\2|(\*\*|__)(?!\s)[^\n]+?(?<!\s)\3|~~(?!\s)[^\n]+?(?<!\s)~~|\*(?!\s)[^*\n]+?(?<!\s)\*|(?<![a-zA-Z0-9])_(?!\s)[^_\n]+?(?<!\s)_(?![a-zA-Z0-9]))/g;

interface RichTextOptions {
  isOwn: boolean;
  accentHex?: string;
  baseStyle?: TextStyle;
}

function openExternalSafely(rawUrl: string) {
  const safe = sanitizeExternalUrl(rawUrl);
  if (safe) {
    Linking.openURL(safe).catch(() => {});
  }
}

function renderInlineTokens(
  text: string,
  opts: RichTextOptions,
  keyPrefix: string,
  depth = 0
): React.ReactNode[] {
  if (!text) return [];
  if (depth > 4) return [text];

  const { isOwn, accentHex = '#38BDF8' } = opts;
  const linkColor = isOwn ? '#ffffff' : accentHex;
  const codeBg = isOwn ? 'rgba(0,0,0,0.22)' : 'rgba(148,163,184,0.18)';

  const parts: React.ReactNode[] = [];
  const regex = new RegExp(INLINE_TOKEN_RE.source, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const tokenKey = `${keyPrefix}-t-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      parts.push(
        <Text
          key={tokenKey}
          style={{
            fontFamily: 'monospace',
            fontSize: 12,
            backgroundColor: codeBg,
            color: isOwn ? '#ffffff' : undefined,
          }}
        >
          {` ${token.slice(1, -1)} `}
        </Text>
      );
    } else if (token.startsWith('[')) {
      const mdLink = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (mdLink) {
        const label = mdLink[1];
        const safeHref = sanitizeExternalUrl(mdLink[2]);
        if (safeHref) {
          parts.push(
            <Text
              key={tokenKey}
              onPress={() => openExternalSafely(safeHref)}
              style={{
                color: linkColor,
                textDecorationLine: 'underline',
              }}
            >
              {renderInlineTokens(label, opts, `${tokenKey}-ml`, depth + 1)}
            </Text>
          );
        } else {
          parts.push(label);
        }
      } else {
        parts.push(token);
      }
    } else if (token.startsWith('http://') || token.startsWith('https://')) {
      const cleanUrl = token.replace(/[),.!?;:]+$/, '');
      const safeHref = sanitizeExternalUrl(cleanUrl);
      const trailing = token.slice(cleanUrl.length);
      if (safeHref) {
        parts.push(
          <Text key={tokenKey}>
            <Text
              onPress={() => openExternalSafely(safeHref)}
              style={{
                color: linkColor,
                textDecorationLine: 'underline',
              }}
            >
              {cleanUrl}
            </Text>
            {trailing}
          </Text>
        );
      } else {
        parts.push(token);
      }
    } else if (token.startsWith('@')) {
      parts.push(
        <Text
          key={tokenKey}
          style={{
            fontWeight: '700',
            color: isOwn ? '#ffffff' : accentHex,
            textDecorationLine: isOwn ? 'underline' : 'none',
          }}
        >
          {token}
        </Text>
      );
    } else if (
      (token.startsWith('***') && token.endsWith('***') && token.length > 6) ||
      (token.startsWith('___') && token.endsWith('___') && token.length > 6)
    ) {
      parts.push(
        <Text key={tokenKey} style={{ fontWeight: '700', fontStyle: 'italic' }}>
          {renderInlineTokens(token.slice(3, -3), opts, `${tokenKey}-bi`, depth + 1)}
        </Text>
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**') && token.length > 4) ||
      (token.startsWith('__') && token.endsWith('__') && token.length > 4)
    ) {
      parts.push(
        <Text key={tokenKey} style={{ fontWeight: '700' }}>
          {renderInlineTokens(token.slice(2, -2), opts, `${tokenKey}-b`, depth + 1)}
        </Text>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~') && token.length > 4) {
      parts.push(
        <Text
          key={tokenKey}
          style={{ textDecorationLine: 'line-through', opacity: 0.78 }}
        >
          {renderInlineTokens(token.slice(2, -2), opts, `${tokenKey}-s`, depth + 1)}
        </Text>
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*') && token.length > 2) ||
      (token.startsWith('_') && token.endsWith('_') && token.length > 2)
    ) {
      parts.push(
        <Text key={tokenKey} style={{ fontStyle: 'italic' }}>
          {renderInlineTokens(token.slice(1, -1), opts, `${tokenKey}-i`, depth + 1)}
        </Text>
      );
    } else {
      parts.push(token);
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

function renderLinesBlock(
  block: string,
  opts: RichTextOptions,
  blockKey: string
): React.ReactNode[] {
  const lines = block.split('\n');
  const out: React.ReactNode[] = [];

  lines.forEach((line, lineIdx) => {
    const lineKey = `${blockKey}-l-${lineIdx}`;
    if (lineIdx > 0) out.push('\n');

    const headingMatch = /^#{1,3}\s+(.+)$/.exec(line);
    const bulletMatch = /^[\-\*]\s+(.+)$/.exec(line);
    const quoteMatch = /^>\s+(.+)$/.exec(line);

    if (headingMatch) {
      out.push(
        <Text key={`${lineKey}-h`} style={{ fontWeight: '700' }}>
          {renderInlineTokens(headingMatch[1], opts, `${lineKey}-hi`)}
        </Text>
      );
    } else if (bulletMatch) {
      out.push(
        <Text key={`${lineKey}-li`}>
          {'• '}
          {renderInlineTokens(bulletMatch[1], opts, `${lineKey}-lic`)}
        </Text>
      );
    } else if (quoteMatch) {
      out.push(
        <Text key={`${lineKey}-q`} style={{ fontStyle: 'italic', opacity: 0.9 }}>
          {'│ '}
          {renderInlineTokens(quoteMatch[1], opts, `${lineKey}-qi`)}
        </Text>
      );
    } else {
      out.push(
        <Text key={`${lineKey}-r`}>
          {renderInlineTokens(line, opts, `${lineKey}-ri`)}
        </Text>
      );
    }
  });

  return out;
}

export function renderRichMessageText(
  text: string,
  opts: RichTextOptions
): React.ReactNode {
  if (!text) return null;
  const normalized = text.replace(/\r\n/g, '\n');
  const codeBlockRe = /```(?:[a-zA-Z0-9_-]+)?\n?([\s\S]*?)```/g;
  const segments: React.ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  let segIdx = 0;

  while ((match = codeBlockRe.exec(normalized)) !== null) {
    if (match.index > cursor) {
      segments.push(
        <React.Fragment key={`blk-${segIdx++}`}>
          {renderLinesBlock(normalized.slice(cursor, match.index), opts, `b-${segIdx}`)}
        </React.Fragment>
      );
    }
    const codeText = match[1].replace(/^\n+|\n+$/g, '');
    segments.push(
      <Text
        key={`code-${segIdx++}`}
        style={{
          fontFamily: 'monospace',
          fontSize: 12,
          backgroundColor: opts.isOwn ? 'rgba(0,0,0,0.22)' : 'rgba(148,163,184,0.18)',
        }}
      >
        {`\n${codeText}\n`}
      </Text>
    );
    cursor = codeBlockRe.lastIndex;
  }

  if (cursor < normalized.length) {
    segments.push(
      <React.Fragment key={`blk-${segIdx++}`}>
        {renderLinesBlock(normalized.slice(cursor), opts, `b-${segIdx}`)}
      </React.Fragment>
    );
  }

  return segments;
}
