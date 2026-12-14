# Phase 2 Summary — WS connection, chats list, room screen

## Files created

| Path | Description |
|------|-------------|
| `mobile/hooks/useWS.ts` | `useWS<T>` and `useSendWS` hooks wrapping wsClient |
| `mobile/hooks/useRooms.ts` | Fetches `/api/rooms`, refreshes on 5 WS room events |
| `mobile/app/(room)/_layout.tsx` | Stack layout (headerShown: false) for room route group |
| `mobile/app/(room)/[id].tsx` | Full chat room screen (messages, input, typing indicator) |

## Files modified

| Path | Change |
|------|--------|
| `mobile/app/_layout.tsx` | Added `AppShell` inner component with WS connect/disconnect and auth guard redirect |
| `mobile/app/(tabs)/chats.tsx` | Replaced placeholder with real `FlatList` chats screen |

## TypeScript issues encountered and fixed

**Duplicate `data` prop on `FlatList`** in `(room)/[id].tsx` — the initial write had both `data={messages}` and `data={[...messages].reverse()}` on the same element (a copy-paste oversight). Removed the first occurrence, keeping only the reversed array for the inverted list.

No other type errors. `npx tsc --noEmit` exits 0 with no output.

## What Phase 3 should tackle

- **Calls screen** (`(tabs)/calls.tsx`): call log list using `CallLogEntry`, WebRTC/LiveKit integration for audio and video calls, incoming call UI with accept/decline.
- **Friends screen** (`(tabs)/friends.tsx`): friend list using `FriendSummary`, send/accept/decline friend requests, online presence badges.
- **Notifications**: push notification registration (Expo Notifications), handling incoming call and message notifications while the app is backgrounded, deep-link routing from notification tap to the correct room or call screen.
