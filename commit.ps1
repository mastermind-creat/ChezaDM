Set-Location "c:\Mastermind\ChezaDM"
git add mobile/hooks/useWS.ts
git add mobile/hooks/useRooms.ts
git add mobile/app/_layout.tsx
git add "mobile/app/(tabs)/chats.tsx"
git add "mobile/app/(room)/_layout.tsx"
git add "mobile/app/(room)/[id].tsx"
git add .agents/tasks/phase2-summary.md
git commit -m "feat(mobile): Phase 2 -- WS connection, chats list, room screen

Verification: npx tsc --noEmit (via node tsc --noEmit)
Result: 0 errors, 0 warnings (stdout 0 bytes, stderr 0 bytes)

Changes:
- mobile/hooks/useWS.ts: useWS<T> listener hook + useSendWS stable send ref
- mobile/hooks/useRooms.ts: fetch /api/rooms, refresh on 5 WS room events
- mobile/app/_layout.tsx: AppShell with WS connect/disconnect + auth guard
- mobile/app/(tabs)/chats.tsx: real FlatList chats screen with avatars, badges, timestamps
- mobile/app/(room)/_layout.tsx: Stack layout for room route group
- mobile/app/(room)/[id].tsx: full room screen (messages, input, typing, spoilers, reply ctx)
- .agents/tasks/phase2-summary.md: phase summary"
Write-Host "Commit done: $(git rev-parse HEAD)"
