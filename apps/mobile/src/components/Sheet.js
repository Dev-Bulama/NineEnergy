import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from './icons';
import { T } from './ui';
import { SPACE, useTheme } from '../theme';
import { useKeyboardInset } from '../lib/useKeyboardInset';

/** Bottom sheet: slides up over the screen; tap outside or ✕ to close (unless busy). */
export default function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  dismissible = true,
  testID,
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardInset();
  const close = () => dismissible && onClose?.();
  return (
    <Modal
      visible={open}
      transparent
      animationType="slide"
      onRequestClose={close}
      statusBarTranslucent
    >
      <View
        ref={kb.ref}
        collapsable={false}
        onLayout={kb.onLayout}
        style={{ flex: 1, paddingBottom: kb.inset }}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={styles.backdrop}
            onPress={close}
            accessibilityLabel="Close"
            accessibilityRole="button"
          />
          <View
            testID={testID}
            accessibilityViewIsModal
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface1,
                borderColor: colors.border,
                paddingBottom: insets.bottom + SPACE(5),
              },
            ]}
          >
            <View style={[styles.grab, { backgroundColor: colors.borderStrong }]} />
            <View style={styles.head}>
              <View style={{ flex: 1 }}>
                {title && (
                  <T variant="heading" accessibilityRole="header">
                    {title}
                  </T>
                )}
                {subtitle && (
                  <T variant="muted" style={{ marginTop: 2 }}>
                    {subtitle}
                  </T>
                )}
              </View>
              {dismissible && (
                <Pressable
                  onPress={close}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                >
                  <X size={24} color={colors.muted} />
                </Pressable>
              )}
            </View>
            {children}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: SPACE(5),
    maxHeight: '88%',
  },
  grab: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    marginTop: SPACE(2.5),
    marginBottom: SPACE(3),
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: SPACE(4) },
});
