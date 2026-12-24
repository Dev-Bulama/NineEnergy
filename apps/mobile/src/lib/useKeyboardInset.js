import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * Android: how much of a view the on-screen keyboard covers, so the view can pad itself and
 * keep the focused field in reach.
 *
 * The app draws edge to edge. Up to Android 14 the system still shrinks the window when the
 * keyboard opens; from Android 15 it doesn't, and the keyboard simply covers the bottom of
 * the screen. Measuring the real overlap works for both: where the window shrank, the view
 * already ends above the keyboard and the inset is 0.
 *
 * Usage: const kb = useKeyboardInset(); <View ref={kb.ref} onLayout={kb.onLayout}
 * style={{ paddingBottom: kb.inset }}>. Always 0 on iOS (KeyboardAvoidingView handles it).
 */
export function useKeyboardInset() {
  const ref = useRef(null);
  const keyboardTop = useRef(null);
  const [inset, setInset] = useState(0);

  const measure = useCallback(() => {
    const top = keyboardTop.current;
    if (top == null || !ref.current?.measureInWindow) {
      setInset(0);
      return;
    }
    ref.current.measureInWindow((x, y, width, height) => {
      if (keyboardTop.current == null) return;
      setInset(Math.max(0, Math.round(y + height - top)));
    });
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      keyboardTop.current = e?.endCoordinates?.screenY ?? null;
      measure();
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTop.current = null;
      setInset(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [measure]);

  return { ref, inset, onLayout: measure };
}
