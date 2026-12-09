# Settings Style Tab Rewrite — Summary

**Commit:** `fix(settings): wire Style tab to ThemeContext, fix tab pill height, add backdrop grid`  
**File changed:** `mobile/app/settings/index.tsx`

---

## Changes Made

### Tab pill height fix
Added `flexDirection: 'row'` and `alignItems: 'center'` to `tabRowContent`, and `alignSelf: 'flex-start'` to `tabPill`. Previously the pills could stretch to fill a tall content container; they now size to their intrinsic height.

### Removal of local `themeName` / `accentHex` state
Removed the two `useState` declarations (`const [themeName, setThemeName]` and `const [accentHex, setAccentHex]`) that were local-only dummies. State is now driven by ThemeContext so changes persist via SecureStore.

### Removed local `ACCENT_OPTIONS` and `THEME_OPTIONS` constants
The file-level constant declarations for `ACCENT_OPTIONS` (5-entry array with `hex`/`label`) and `THEME_OPTIONS` (the `as const` tuple) were removed. Both are now imported from `../../context/ThemeContext` alongside `BACKDROP_OPTIONS` and `AppTheme`.

### `useTheme()` hoisted to component top level
```ts
const { accent, theme, setAccent, setTheme, backdrop, setBackdrop } = useTheme();
const { width: screenWidth } = Dimensions.get('window');
```
Placed immediately after the existing `useRouter` / `useAuth` calls so all nested render functions can close over the live values.

### Live preview strip
A `previewCard` at the top of the Style tab shows two chat bubbles side-by-side: a fixed-colour left bubble and a right bubble whose `backgroundColor` is set to `accent.hex`. A caption line reads `Accent: <label> · Theme: <label>`, updating in real time when selections change.

### Theme 2-column grid with cards
`THEME_OPTIONS` (7 entries from ThemeContext) are rendered in a `flexWrap` row. Each card is `(screenWidth - 48) / 2` wide × 88 px tall, uses `t.bg` as its background, shows an emoji icon, a stripe rectangle in `t.card` colour, and the theme label in `t.text` colour. A selected card gets a blue `borderColor` and a 18 × 18 check-badge in the top-right corner.

### Accent 4-option horizontal row (52 px circles)
`ACCENT_OPTIONS` (4 entries: Cobalt, Emerald, Sunset, Crimson) are rendered as 52 × 52 circles. The selected circle shows a white `Check` icon inside and a 3 px white border. A label sits beneath each circle.

### Backdrop 3-column grid with two-tone swatches
`BACKDROP_OPTIONS` (6 entries) are rendered in a `flexWrap` row at `(screenWidth - 56) / 3` width. Each swatch is 70 px tall, split into two equal `flex: 1` halves coloured `opt.color1` and `opt.color2 ?? opt.color1`, giving a gradient-like preview without actual gradients. Selected swatches get a blue 2 px border.

### App info row with `RefreshCw` icon
The version card now uses the `RefreshCw` icon (from `lucide-react-native`) next to "Check for updates" instead of a plain text "Check" link. Alert title changed to "Up to date" to match the spec.

---

## TypeScript result (`tsc --noEmit`)

```
EXIT:0
```

No type errors. The `AppTheme` type import is used only as a type annotation on the `setTheme` call signature (inferred from the context), so it was imported with `type` to satisfy strict import rules. The unused old Style-tab style entries (`pillRow`, `themePill*`, `accentRow`, `accentCircle*`, `accentLink`) were removed from the `styles` object.
