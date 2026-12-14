# Batch 1 Components — Implementation Summary

## Commits

| SHA | Message |
|-----|---------|
| `12bdbb5` | feat(mobile): CallModal, RoomInfoModal, ChatProfileModal, PollModal, ResourceVaultModal |
| `acff6bf` | feat(mobile): (amend — package-lock.json) |
| `76bdcbf` | fix(mobile): GifPicker import paths and VoiceNoteBubble AVPlaybackStatus type |

## Components created (`mobile/components/`)

### CallModal.tsx
- Full-screen Modal overlay for incoming and active calls.
- Incoming phase: caller avatar (80px), name, kind label, Accept (green `Phone`) / Decline (red `PhoneOff`) buttons.
- Active phase: duration timer via `setInterval`, Mute toggle (`Mic`/`MicOff`), Speaker toggle (`Volume2`/`VolumeX`), End call (`PhoneOff` red).
- Sends `CALL_RESPONSE` (accept/decline) and `CALL_END` via `wsClient.send`.
- TODO comment for Phase 4 LiveKit RN session initiation.

### RoomInfoModal.tsx
- Bottom-sheet Modal with `ScrollView`.
- Room identity: editable name (admin only), invite code with copy button, type badge, online count.
- Actions row: Pin/Unpin, Mute/Unmute, +48h extend (`POST /api/rooms/:id/extend`), End/Leave.
- Members `FlatList`: avatar, name, @username, online dot, Admin badge, remove button (admin only).
- Join requests section (admin only): Approve / Decline via `POST /api/rooms/:id/join-requests/:id`.
- Appearance section (admin only): accent color picker (4 circles).
- End session confirmation with two-step confirm UI.

### ChatProfileModal.tsx
- Bottom-sheet Modal with `ScrollView`.
- Fetches `GET /api/rooms/:roomId/members/:userId/profile` with Bearer token.
- Shows avatar (64px), name, @username, online status, vibe, bio, location (`MapPin`).
- Friend action buttons keyed on `friendStatus`: none → Add friend, outgoing → Cancel, incoming → Accept/Decline, friends → Remove (with confirm).
- Send DM button when `directRoomId` is in the profile response — navigates via `expo-router`.

### PollModal.tsx
- Bottom-sheet Modal with `ScrollView`.
- Question `TextInput` + 2–6 option inputs with Add / Remove controls.
- Posts `{ type: 'CHAT_MESSAGE', messageType: 'POLL', content: JSON.stringify({question, options, votes: {}}) }` via `wsClient.send`.

### ResourceVaultModal.tsx
- Bottom-sheet Modal with filter tabs: All · Media · Files · Links.
- Fetches `GET /api/rooms/:roomId/resources` with Bearer token.
- Media: 3-column thumbnail grid, tap → Alert (Phase 4 lightbox).
- Files: icon + filename + "Open in browser" row, tap → `Linking.openURL`.
- Links: `Link2` icon + URL, tap → `Linking.openURL`.
- Empty state per tab.

## Wiring in `mobile/app/(room)/[id].tsx`

- Added imports: `CallModal`, `RoomInfoModal`, `ChatProfileModal`, `PollModal`, `ResourceVaultModal`, `BarChart3`.
- New state: `callModalData`, `showRoomInfoModal`, `roomInfoMembers`, `chatProfileTarget`, `showPollModal`, `showResourceVault`.
- `useWS<CallInvitePayload>('CALL_INVITE')` → sets `callModalData` (room-scoped guard by `roomId`).
- `useEffect` loads members when `showRoomInfoModal` opens.
- `renderBubbleBody` POLL case: parses JSON, renders question + tappable option rows with percentage fill bar using `accent.hex`.
- Sender avatar / name row is now a `TouchableOpacity` → opens `ChatProfileModal`.
- Input bar: added `BarChart3` icon button → opens `PollModal`.
- Kebab "Shared files" → `setShowResourceVault(true)`; "Room members" → `setShowRoomInfoModal(true)`.
- Header tap → `setShowRoomInfoModal(true)` (replaced `setShowRoomInfoSheet`).
- Old placeholder room-info sheet Modal removed and replaced with `<RoomInfoModal>`.
- `<CallModal>`, `<ChatProfileModal>`, `<PollModal>`, `<ResourceVaultModal>` rendered at bottom of JSX tree.

## Wiring in `mobile/app/_layout.tsx` (AppShell)

- Added imports: `useWS`, `CallModal`, `useCallback`, `useState`.
- `CallInvitePayload` interface defined locally.
- `AppShell` has `callModalData` state.
- `useWS<CallInvitePayload>('CALL_INVITE')` global listener → sets `callModalData`.
- `<CallModal>` rendered alongside `<Stack>` inside a Fragment — visible from any screen.

## TypeScript check

`npx tsc --noEmit` run from `mobile/` — **no errors** (empty output).

Pre-existing errors in `GifPicker.tsx` (wrong import path `../../context/`) and `VoiceNoteBubble.tsx` (implicit `any` on `AVPlaybackStatus` callback) were also fixed in commit `76bdcbf`.
