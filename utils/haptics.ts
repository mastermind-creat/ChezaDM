export type HapticStyle = 'selection' | 'light' | 'medium' | 'heavy' | 'success' | 'warning';

export function triggerHaptic(style: HapticStyle = 'light'): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    switch (style) {
      case 'selection':
        navigator.vibrate(5);
        break;
      case 'light':
        navigator.vibrate(8);
        break;
      case 'medium':
        navigator.vibrate(16);
        break;
      case 'heavy':
        navigator.vibrate(26);
        break;
      case 'success':
        navigator.vibrate([10, 28, 14]);
        break;
      case 'warning':
        navigator.vibrate([14, 24, 14]);
        break;
    }
  } catch {
    // Ignore vibration permission / platform errors
  }
}
