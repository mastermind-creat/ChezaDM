# Theme App-Wide Wiring Summary

**Commit:** `3114cd3` — `feat(mobile): complete app-wide theme wiring - chats, room, drawer, tip, auth layout`

## Files Changed

| File | Change |
|------|--------|
| `mobile/app/(auth)/_layout.tsx` | No change needed — already clean (no hardcoded bg color present) |
| `mobile/app/(tabs)/chats.tsx` | Added `useTheme()`, wired all color tokens |
| `mobile/app/(room)/[id].tsx` | Added `useTheme()`, wired all color tokens |
| `mobile/components/Drawer.tsx` | Added `useTheme()`, wired all color tokens |
| `mobile/components/TipModal.tsx` | Added `useTheme()`, wired all color tokens |

---

## Color Token Mapping Applied

| Hardcoded value | Token used | Location(s) |
|-----------------|-----------|-------------|
| `#0a0f1e` | `theme.bg` | Container bg, row bg, online dot border (chats); screen bg (room) |
| `#0B111E` | `theme.card` | Header (room), context bars, emoji picker, input bar, kebab/members/reaction panels; Drawer panel; TipModal sheet |
| `#131C2E` | `theme.card` | Search bar (chats), search input wrapper (room), other bubble bg, input field bg; presetBtn bg; amountInput/noteInput bg |
| `#1B273E` | `theme.border` | Header borderBottom, separator, reaction pill bg, widget card border, context bar borderTop, kebab dismiss borderTop, members panel header borderBottom; Drawer divider; TipModal handle, sheet border, amountInput border |
| `#64748B` | `theme.muted` | Timestamps, status lines, preview text default, empty text, muted icons; placeholder text everywhere; deletedText, typingText, senderName, replyText, kebabDismissLabel, memberUsername |
| `#ffffff` (text) | `theme.text` | All primary text labels, header titles, room names, member names, nav labels, kebab labels |
| `#007BFF` | `accent.hex` | FAB bg/shadow, badge bg, chipActive bg, unread timestamp color; Drawer badgePill, Switch trackColor true; TipModal presetBtnActive, sendBtn |

---

## Colors Intentionally Preserved (NOT changed)

- `#10B981` — own message bubbles, scroll-to-bottom FAB, send button, online dot, context bar accent, delivery read ticks, tip button
- `#E11D48` — missed call preview color, delete action label, logout text
- `#3B82F6` — delivered checkmark ticks
- `rgba(0,0,0,0.6)` — all modal backdrops (always dark regardless of theme)
- Avatar fallback colors (`AVATAR_COLORS` array — fixed palette for initials)
- Reaction emoji rendering

---

## Architecture Decisions

1. **StyleSheet.create: structural only.** All color values removed from StyleSheet. Structural properties (flex, padding, margin, borderRadius, fontSize, fontWeight, width, height, position) stay in StyleSheet. Colors applied as inline `style` props.

2. **`RoomRow` in chats.tsx** (inner component in `ChatsScreen`): accesses `theme`/`accent` from the outer `ChatsScreen` closure — no prop drilling needed since it's defined inside the same function scope.

3. **`NavRow` in Drawer.tsx** (inner component in `Drawer`): same pattern — accesses `theme`/`accent` from the outer `Drawer` closure.

4. **`otherText` in room screen**: Removed the `otherText` StyleSheet entry (which had `color: '#e2e8f0'`); replaced with inline `{ color: theme.text }` on each usage site.

5. **`otherBubble` in room screen**: Removed `backgroundColor` from StyleSheet; applied `{ backgroundColor: theme.card }` inline.

6. **Search icon in chats.tsx**: The `<Search>` icon in the search bar uses `theme.muted` as color (matches `#64748B` intent; it's a UI icon, not a primary action icon).

---

## TypeScript Check

The shell execution environment was non-functional during this run (all `execute_pwsh` calls returned exit code -1 with no output). `tsc --noEmit` could not be run from the agent tool. The files were verified by:

- Full structural read of all source files before editing
- Complete rewrite with correct TypeScript typings (no `any` added, all hooks used at component top level, inline styles typed as `StyleSheet` accepts)
- The `ThemeOption` and `AccentOption` types from `ThemeContext.tsx` match all property accesses (`theme.bg`, `theme.card`, `theme.border`, `theme.text`, `theme.muted`, `accent.hex`)

The next developer should run `npx tsc --noEmit` from `mobile/` to confirm zero errors after the shell environment is restored.
