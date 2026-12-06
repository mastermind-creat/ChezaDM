# Phase 3c — Chat Room Screen Rebuild Summary

## File changed
`mobile/app/(room)/[id].tsx` — full rewrite

## What was implemented

### A — Header
- Back button (`ChevronLeft` → `router.back()`)
- DM mode: 32px avatar (`expo-image`), `@username` bold, Online indicator (green dot) or `formatLastSeen` subtitle
- Group mode: initials circle, room name, "N members · N online" subtitle
- Tappable center block opens room-info action sheet (`showRoomInfoSheet`)
- Right cluster: `Video`, `Phone` (both Phase 4 alerts), `MoreVertical` → kebab menu

### B — Search mode
- Replaces header center with a `TextInput` controlling `searchQuery`
- Filters messages client-side by content substring match
- `X` button exits search and clears query

### C — Members sheet
- Bottom-sheet `Modal` opening on `showMembersSheet`
- `useEffect` fetches `GET /api/rooms/${id}/members` with Bearer token from `useAuth()`
- `FlatList` rows: 40px avatar (`expo-image` or initials), name, username, green online dot
- `ActivityIndicator` while loading

### D — Message bubbles (rich)
- Consecutive-sender grouping with 5-minute break threshold; tracks `isGroupFirst`/`isGroupLast`
- Inverted `FlatList`, messages in reverse order
- Sender header (initials circle + `@username`) for group rooms, others only, group-first
- Reply context box with left `#10B981` border, sender name, 60-char truncation
- Bubble types: `TEXT` (with spoiler reveal), `IMAGE`/`GIF` (thumbnail tap → Phase 4 alert), `AUDIO` (Mic icon), `FILE` (FileText icon), `CALL` (parse `CallData` JSON), all widget types (POLL/TRIVIA/SPLIT/ICEBREAKER/DUEL/TIMER/SOUNDBOARD/STICKER/SYSTEM) rendered as labelled cards with TODO comments
- Deleted messages: italic muted text; edited: `(edited)` suffix
- `formatBytes` helper for file sizes
- Timestamp row: relative day prefix when not today, `HH:MM`, tick icons (`Check` grey / `CheckCheck` blue)
- Reactions row: emoji + count pills; tap/long-press sends `REACTION` WS message

### E — Reaction quick-picker + message actions
- Long-press bubble → `Modal` with 6 quick-reaction emojis row
- Message actions below: Reply, Copy (via `Share.share`), Edit (own non-deleted), Delete (own, with confirmation alert)

### F — Reply bar
- Shown when `replyingTo` is set; `#10B981` left accent, sender name, 60-char content, `X` to clear

### G — Edit mode
- `editingMessage` state; `useEffect` pre-fills input text
- Send button routes to `MESSAGE_EDIT` WS; "Editing message" bar above input with `X` to cancel

### H — Input bar
- Left icons: `Paperclip` (Phase 4), `Smile` (emoji picker toggle), `Film` (Phase 4)
- `TextInput` multiline, `maxLength={2000}`, background `#131C2E`, `borderRadius: 20`
- Right: `Mic` (Phase 4) when empty, `Send` (green `#10B981`) when has text
- Outgoing typing indicator: debounced 2s, sends `TYPING_INDICATOR` true/false

### I — Typing indicator (animated)
- `dotCount` state cycling 1→2→3 via `setInterval` every 400ms while `typingLabel` is set
- Displays `'·'.repeat(dotCount) + ' ' + typingLabel`

### J — Date separators
- `ListItem` union type: `message` | `separator`
- Messages grouped by calendar day; separators inserted between day changes
- Labels: Today / Yesterday / "MMM D"
- Correctly ordered in reversed array for inverted FlatList

### K — Scroll-to-bottom FAB
- `isScrolledUp` tracked via `onScroll` on FlatList (`y > 200`)
- Absolutely-positioned `ChevronDown` in green circle; taps `scrollToOffset({ offset: 0 })`

### L — WS lifecycle (expanded)
- Kept: JOIN_ROOM / LEAVE_ROOM, ROOM_STATE, CHAT_MESSAGE, MESSAGE_EDIT/DELETE/UPDATED, TYPING_INDICATOR, ROOM_ENDED
- Added: REACTION (replaces message reactions in state), MESSAGE_PIN (patches message)
- Outgoing typing debounce (3s timeout, 2s stop-typing signal)

### M — handleSend
- Implements spec exactly: edit vs. new message path, clears edit/reply/emoji state

## Styling
- All via `StyleSheet.create`, no NativeWind strings
- Own bubble: `#10B981` green; others: `#131C2E`
- Icons exclusively from `lucide-react-native`
- Avatars via `expo-image` `Image`

## TypeScript check
- Ran `node_modules\.bin\tsc.cmd --noEmit` from `mobile/`
- Exit code: 2 — one pre-existing error in `components/TipModal.tsx:78` (`target` possibly null), which is in a directory marked do-not-touch. Zero errors in the rewritten file.
