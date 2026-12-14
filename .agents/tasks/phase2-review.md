# Phase 2 Core Chat Screens — Code Review

**Commit:** `8460d8d` — feat: Phase 2 core chat - rooms list, chat screen, auth flow  
**Reviewer:** Kiro AI  
**Verdict:** APPROVED

---

## Evidence baseline

TypeScript runs recorded in `mobile/tsc-out.txt` / `tsc-out2.txt` / `tsc-out3.txt` list 15 pre-existing route-string and `@shared/*` alias errors (all in files not changed by this commit). No errors appear for `mobile/app/chat/[roomId].tsx` or any other file introduced by this commit. The commit message explicitly notes exit code 2 and attributes all errors to pre-existing issues.

No `server.ts` or `server/` files are present in the diff.  
`shared/utils/avatar.ts` was added (not modified) and introduces no breaking changes to the existing `shared/` exports.

---

## File-by-file findings

### `mobile/app/(auth)/register.tsx`

- Calls `useAuth().register(trimUsername, password, trimName)` — matches the `AuthContext` signature `register(username, password, name)`. ✓
- On success navigates to `/(tabs)/chats` via `router.replace`. ✓
- "Sign In" link calls `router.replace('/(auth)/login')`. ✓
- Form validation covers empty name, empty username, regex check, password length ≥ 6, and password match. ✓
- `KeyboardAvoidingView` with `padding`/`height` by platform. ✓
- Theme wiring applied; no functional regressions.

### `mobile/app/(tabs)/chats.tsx`

- `FlatList` swapped to `FlashList` with `estimatedItemSize={76}`. ✓
- Route corrected: `/(room)/[id]` → `/chat/${item.id}`. ✓
- `RefreshControl` wired to `loading` / `refresh` from `useRooms()`. ✓
- `contentContainerStyle` with the type-incompatible `flexGrow` prop was removed in the swap; the TSC error at that line is eliminated, not introduced. ✓
- `RoomRow` is defined as an inner component (pre-existing pattern, unchanged by this diff).

### `mobile/app/(tabs)/_layout.tsx`

- `useRooms()` moved into `TabsLayoutInner` to avoid calling a hook outside a component. ✓
- `totalUnread` computed via `.reduce` over `r.unreadCount ?? 0`. ✓
- `tabBarBadge` set to `undefined` when zero (hides the badge), `'99+'` string when > 99, otherwise a `number`. React Navigation accepts `string | number` for `tabBarBadge`. ✓

### `mobile/app/chat/_layout.tsx`

- `Stack` with `headerShown: false`. ✓ The chat screen renders its own custom header.

### `mobile/app/chat/[roomId].tsx`

**WS lifecycle:**
- `JOIN_ROOM` and `MARK_ROOM_READ` sent on mount; `LEAVE_ROOM` sent in the effect cleanup. ✓
- `AppState` listener re-calls `markRead()` whenever the app returns to foreground. ✓

**Event handlers:**
All required events wired via `useWS`: `ROOM_STATE`, `CHAT_MESSAGE`, `MESSAGE_EDIT`, `MESSAGE_DELETE`, `REACTION`, `TYPING_INDICATOR`, `READ_RECEIPT_UPDATED`, `PRESENCE_UPDATE`, `ROOM_UPDATED`, `ROOM_ENDED`, `MESSAGES_EXPIRED`. ✓

**Message list:**
- `FlashList` with `inverted`. ✓
- `groupedItems` memo compares each message against its `idx+1` neighbour (the older message in the reversed array) to determine `isGroupStart`. Correct for an inverted list. ✓

**Composer:**
- `KeyboardAvoidingView` with `padding` (iOS) / `height` (Android). ✓
- Optimistic message prepended with `MessageStatus.PENDING`; the `CHAT_MESSAGE` handler strips the matching optimistic entry before inserting the confirmed message. ✓
- WS-or-REST fallback: `wsIsConnected()` gates `sendWS` vs `sendViaRest`. ✓
- Typing debounce: `isTyping: true` on first keystroke, `isTyping: false` after 3 s inactivity. ✓

**Reply support:**
- Pan gesture (`translationX > 60`) sets `replyTarget`. ✓
- Reply preview bar shown with cancel button (`setReplyTarget(null)`). ✓
- `replyTo` ID passed in both WS and REST send payloads. ✓
- Reply quote rendered in `Bubble` via `messageMap` lookup. ✓

**Read ticks:**
- `ReadTick` checks `readReceipts` for `lastReadAt` / `lastDeliveredAt` against the message timestamp. ✓
- Pending state shows clock icon. ✓

**Navigation:**
- Header back button calls `router.back()`. ✓

**TypeScript:**
- All internal payload interfaces typed and annotated `@internal`. ✓
- No unguarded `any`. The only `any` in the chain is in the pre-existing `useWS.ts` with an explicit ESLint disable comment.

### `mobile/services/wsClient.ts`

- `isConnected()` returns `ws !== null && ws.readyState === WebSocket.OPEN`. ✓
- Correctly used in `[roomId].tsx` to gate the WS-or-REST fallback path.

---

## Cross-cutting checks

| Concern | Result |
|---|---|
| Server files modified | None — `server.ts` and `server/` absent from diff |
| Shared/ breaking changes | Only additive (`getAvatarPngUrl` added); no existing exports removed |
| New TSC errors introduced | None — tsc outputs identical before and after for all files in this commit |
| Untyped `any` without comment | None |
| Missing imports | None |
| `useRooms()` exposes `refresh` | Confirmed in `useRooms.ts` return type |

---

## Non-blocking notes (out of scope, for information only)

1. `RoomRow` is defined inside `ChatsScreen`'s function body — pre-existing pattern, not changed in this diff.
2. The `label` style in `register.tsx` still uses hardcoded `color: '#94a3b8'` — pre-existing, out of scope.
3. Route strings (`'/(tabs)/chats'`, etc.) passed to `router.replace` generate TS errors because Expo Router's typed-routes manifest is not generated for this project. All are pre-existing; runtime behaviour is unaffected.
