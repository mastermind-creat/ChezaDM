import React from 'react';
import { sanitizeExternalUrl } from './safeUrl';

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

function renderPlainSegment(
  segment: string,
  isMe: boolean,
  highlightQuery: string | undefined,
  baseKey: string
): React.ReactNode {
  const needle = highlightQuery?.trim().toLowerCase() || '';
  if (!needle) return segment;
  const lower = segment.toLowerCase();
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  let hitIdx = 0;

  while (cursor < segment.length) {
    const found = lower.indexOf(needle, cursor);
    if (found === -1) {
      nodes.push(segment.slice(cursor));
      break;
    }
    if (found > cursor) {
      nodes.push(segment.slice(cursor, found));
    }
    nodes.push(
      <mark
        key={`${baseKey}-h-${hitIdx++}`}
        className={`rounded px-0.5 font-semibold ${
          isMe
            ? 'bg-amber-300 text-slate-950'
            : 'bg-amber-300/80 dark:bg-amber-400/35 text-inherit'
        }`}
      >
        {segment.slice(found, found + needle.length)}
      </mark>
    );
    cursor = found + needle.length;
  }
  return nodes;
}

const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"'`]+|(?<![a-zA-Z0-9._-])@[a-zA-Z0-9._-]{2,24}|(\*\*\*|___)(?!\s)[^\n]+?(?<!\s)\2|(\*\*|__)(?!\s)[^\n]+?(?<!\s)\3|~~(?!\s)[^\n]+?(?<!\s)~~|\*(?!\s)[^*\n]+?(?<!\s)\*|(?<![a-zA-Z0-9])_(?!\s)[^_\n]+?(?<!\s)_(?![a-zA-Z0-9]))/g;

function renderInlineRich(
  text: string,
  isMe: boolean,
  highlightQuery: string | undefined,
  keyPrefix: string,
  depth = 0
): React.ReactNode {
  if (!text) return null;
  if (depth > 4) {
    return renderPlainSegment(text, isMe, highlightQuery, `${keyPrefix}-d`);
  }

  const parts: React.ReactNode[] = [];
  const regex = new RegExp(INLINE_TOKEN_RE.source, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <React.Fragment key={`${keyPrefix}-p-${idx++}`}>
          {renderPlainSegment(
            text.slice(lastIndex, match.index),
            isMe,
            highlightQuery,
            `${keyPrefix}-ps-${idx}`
          )}
        </React.Fragment>
      );
    }

    const token = match[0];
    const tokenKey = `${keyPrefix}-t-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      parts.push(
        <code
          key={tokenKey}
          className={`px-1.5 py-0.5 rounded-md font-mono text-[12px] ${
            isMe ? 'bg-black/25 text-white' : 'bg-black/10 dark:bg-white/10'
          }`}
        >
          {renderPlainSegment(token.slice(1, -1), isMe, highlightQuery, `${tokenKey}-c`)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const mdLink = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (mdLink) {
        const label = mdLink[1];
        const safeHref = sanitizeExternalUrl(mdLink[2]);
        if (safeHref) {
          parts.push(
            <a
              key={tokenKey}
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`underline break-all ${
                isMe
                  ? 'text-white decoration-white/80 hover:opacity-85'
                  : 'text-[var(--cheza-accent,#007BFF)] dark:text-sky-400 hover:opacity-85'
              }`}
            >
              {renderInlineRich(label, isMe, highlightQuery, `${tokenKey}-ml`, depth + 1)}
            </a>
          );
        } else {
          parts.push(
            <React.Fragment key={tokenKey}>
              {renderPlainSegment(label, isMe, highlightQuery, `${tokenKey}-mlt`)}
            </React.Fragment>
          );
        }
      } else {
        parts.push(
          <React.Fragment key={tokenKey}>
            {renderPlainSegment(token, isMe, highlightQuery, `${tokenKey}-raw`)}
          </React.Fragment>
        );
      }
    } else if (token.startsWith('http://') || token.startsWith('https://')) {
      const cleanUrl = token.replace(/[),.!?;:]+$/, '');
      const safeHref = sanitizeExternalUrl(cleanUrl);
      const trailing = token.slice(cleanUrl.length);
      if (safeHref) {
        parts.push(
          <React.Fragment key={tokenKey}>
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`underline break-all ${
                isMe
                  ? 'text-white decoration-white/80 hover:opacity-85'
                  : 'text-[var(--cheza-accent,#007BFF)] dark:text-sky-400 hover:opacity-85'
              }`}
            >
              {cleanUrl}
            </a>
            {trailing}
          </React.Fragment>
        );
      } else {
        parts.push(<React.Fragment key={tokenKey}>{token}</React.Fragment>);
      }
    } else if (token.startsWith('@')) {
      parts.push(
        <span
          key={tokenKey}
          className={`font-bold ${
            isMe ? 'underline decoration-white/60' : 'text-[var(--cheza-accent,#007BFF)] dark:text-sky-400'
          }`}
        >
          {renderPlainSegment(token, isMe, highlightQuery, `${tokenKey}-m`)}
        </span>
      );
    } else if (
      (token.startsWith('***') && token.endsWith('***') && token.length > 6) ||
      (token.startsWith('___') && token.endsWith('___') && token.length > 6)
    ) {
      parts.push(
        <strong key={tokenKey} className="font-bold">
          <em className="italic">
            {renderInlineRich(token.slice(3, -3), isMe, highlightQuery, `${tokenKey}-bi`, depth + 1)}
          </em>
        </strong>
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**') && token.length > 4) ||
      (token.startsWith('__') && token.endsWith('__') && token.length > 4)
    ) {
      parts.push(
        <strong key={tokenKey} className="font-bold">
          {renderInlineRich(token.slice(2, -2), isMe, highlightQuery, `${tokenKey}-b`, depth + 1)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~') && token.length > 4) {
      parts.push(
        <del key={tokenKey} className="line-through opacity-80">
          {renderInlineRich(token.slice(2, -2), isMe, highlightQuery, `${tokenKey}-s`, depth + 1)}
        </del>
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*') && token.length > 2) ||
      (token.startsWith('_') && token.endsWith('_') && token.length > 2)
    ) {
      parts.push(
        <em key={tokenKey} className="italic">
          {renderInlineRich(token.slice(1, -1), isMe, highlightQuery, `${tokenKey}-i`, depth + 1)}
        </em>
      );
    } else {
      parts.push(
        <React.Fragment key={tokenKey}>
          {renderPlainSegment(token, isMe, highlightQuery, `${tokenKey}-f`)}
        </React.Fragment>
      );
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(
      <React.Fragment key={`${keyPrefix}-e-${idx++}`}>
        {renderPlainSegment(
          text.slice(lastIndex),
          isMe,
          highlightQuery,
          `${keyPrefix}-es-${idx}`
        )}
      </React.Fragment>
    );
  }

  return parts;
}

function renderLinesBlock(
  block: string,
  isMe: boolean,
  highlightQuery: string | undefined,
  blockKey: string
): React.ReactNode {
  const lines = block.split('\n');
  return lines.map((line, lineIdx) => {
    const lineKey = `${blockKey}-l-${lineIdx}`;
    const headingMatch = /^#{1,3}\s+(.+)$/.exec(line);
    const bulletMatch = /^[\-\*]\s+(.+)$/.exec(line);
    const quoteMatch = /^>\s+(.+)$/.exec(line);

    let lineContent: React.ReactNode;
    if (headingMatch) {
      lineContent = (
        <span className="font-bold">
          {renderInlineRich(headingMatch[1], isMe, highlightQuery, `${lineKey}-h`)}
        </span>
      );
    } else if (bulletMatch) {
      lineContent = (
        <span className="inline-flex items-start gap-1.5 max-w-full">
          <span className="opacity-75 select-none shrink-0" aria-hidden="true">
            •
          </span>
          <span className="min-w-0">
            {renderInlineRich(bulletMatch[1], isMe, highlightQuery, `${lineKey}-li`)}
          </span>
        </span>
      );
    } else if (quoteMatch) {
      lineContent = (
        <span className="inline-block border-l-2 border-current/40 pl-2 opacity-90">
          {renderInlineRich(quoteMatch[1], isMe, highlightQuery, `${lineKey}-q`)}
        </span>
      );
    } else {
      lineContent = renderInlineRich(line, isMe, highlightQuery, `${lineKey}-r`);
    }

    return (
      <React.Fragment key={lineKey}>
        {lineIdx > 0 && '\n'}
        {lineContent}
      </React.Fragment>
    );
  });
}

export function renderRichMessageText(
  text: string,
  isMe: boolean,
  highlightQuery?: string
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
          {renderLinesBlock(normalized.slice(cursor, match.index), isMe, highlightQuery, `b-${segIdx}`)}
        </React.Fragment>
      );
    }
    const codeText = match[1].replace(/^\n+|\n+$/g, '');
    segments.push(
      <code
        key={`code-${segIdx++}`}
        className={`block my-1.5 px-3 py-2 rounded-xl font-mono text-xs whitespace-pre-wrap break-words ${
          isMe ? 'bg-black/25 text-white' : 'bg-black/10 dark:bg-white/10'
        }`}
      >
        {renderPlainSegment(codeText, isMe, highlightQuery, `cb-${segIdx}`)}
      </code>
    );
    cursor = codeBlockRe.lastIndex;
  }

  if (cursor < normalized.length) {
    segments.push(
      <React.Fragment key={`blk-${segIdx++}`}>
        {renderLinesBlock(normalized.slice(cursor), isMe, highlightQuery, `b-${segIdx}`)}
      </React.Fragment>
    );
  }

  return segments;
}
