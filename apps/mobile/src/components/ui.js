import { forwardRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Info, XCircle } from './icons';
import { RADIUS, SPACE, useTheme } from '../theme';
import { useKeyboardInset } from '../lib/useKeyboardInset';

/** Text in the theme's colours. variant: body | muted | heading | title | small | label. */
export function T({ variant = 'body', color, style, ...props }) {
  const { colors } = useTheme();
  const v = VARIANTS[variant] || VARIANTS.body;
  return (
    <Text
      {...props}
      style={[
        v,
        {
          color: color || (variant === 'muted' || variant === 'small' ? colors.muted : colors.text),
        },
        style,
      ]}
    />
  );
}
const VARIANTS = StyleSheet.create({
  body: { fontSize: 16, lineHeight: 23 },
  muted: { fontSize: 15, lineHeight: 21 },
  small: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 15, fontWeight: '600', marginBottom: SPACE(1.5) },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800' },
});

export function Logo({ size = 44 }) {
  const { colors } = useTheme();
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="image"
      accessibilityLabel="The Nine Energy"
    >
      <Image source={require('../assets/emblem.png')} style={{ width: size, height: size }} />
      <View style={{ marginLeft: SPACE(2.5) }}>
        <Text style={[styles.logoText, { color: colors.text, fontSize: size * 0.42 }]}>
          THE NINE
        </Text>
        <Text style={[styles.logoText, { color: colors.primary, fontSize: size * 0.46 }]}>
          ENERGY
        </Text>
      </View>
    </View>
  );
}

/** Buttons: primary (yellow), secondary (outlined), ghost (text), danger. */
export function Button({
  title: titleProp,
  children,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon: Icon,
  style,
  testID,
  accessibilityLabel,
}) {
  // The label: `title`, or plain text children (<Button>Save</Button>).
  const title = titleProp ?? (typeof children === 'string' ? children : undefined);
  const { colors } = useTheme();
  const v = {
    primary: { bg: colors.primary, fg: colors.onPrimary, border: colors.primary },
    secondary: { bg: 'transparent', fg: colors.text, border: colors.borderStrong },
    ghost: { bg: 'transparent', fg: colors.primaryInk, border: 'transparent' },
    danger: { bg: colors.danger, fg: '#FFFFFF', border: colors.danger },
  }[variant];
  const off = disabled || loading;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityState={{ disabled: off, busy: Boolean(loading) }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: v.bg, borderColor: v.border, opacity: off ? 0.55 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <>
          {Icon && <Icon size={20} color={v.fg} style={{ marginRight: SPACE(2) }} />}
          <Text style={[styles.buttonText, { color: v.fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

/** Labelled text field with error and hint. `secure` adds a show/hide toggle. */
export const Input = forwardRef(function Input(
  { label, error, hint, secure, icon: Icon, style, required, ...props },
  ref,
) {
  const { colors } = useTheme();
  const [hidden, setHidden] = useState(true);
  const [focused, setFocused] = useState(false);
  return (
    <View style={[{ marginBottom: SPACE(4) }, style]}>
      {label && (
        <T variant="label">
          {label}
          {required && <T color={colors.danger}> *</T>}
        </T>
      )}
      <View
        style={[
          styles.inputBox,
          {
            backgroundColor: colors.surface2,
            borderColor: error ? colors.danger : focused ? colors.primary : colors.border,
          },
        ]}
      >
        {Icon && <Icon size={20} color={colors.muted} style={{ marginRight: SPACE(2) }} />}
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          placeholderTextColor={colors.subtle}
          secureTextEntry={secure && hidden}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { color: colors.text }]}
          {...props}
        />
        {secure && (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            hitSlop={12}
          >
            {hidden ? (
              <Eye size={20} color={colors.muted} />
            ) : (
              <EyeOff size={20} color={colors.muted} />
            )}
          </Pressable>
        )}
      </View>
      {error ? (
        <T
          variant="small"
          color={colors.danger}
          style={{ marginTop: SPACE(1) }}
          accessibilityLiveRegion="polite"
        >
          {error}
        </T>
      ) : hint ? (
        <T variant="small" style={{ marginTop: SPACE(1) }}>
          {hint}
        </T>
      ) : null}
    </View>
  );
});

export function Callout({ tone = 'info', title, children, style }) {
  const { colors } = useTheme();
  const map = {
    info: [colors.info, Info],
    success: [colors.success, CheckCircle2],
    warning: [colors.warning, AlertTriangle],
    danger: [colors.danger, XCircle],
  };
  const [c, Icon] = map[tone] || map.info;
  return (
    <View
      accessibilityRole="alert"
      style={[styles.callout, { borderColor: c, backgroundColor: colors.surface1 }, style]}
    >
      <Icon size={20} color={c} />
      <View style={{ flex: 1, marginLeft: SPACE(3) }}>
        {title && <T style={{ fontWeight: '700', marginBottom: 2 }}>{title}</T>}
        {typeof children === 'string' ? <T variant="muted">{children}</T> : children}
      </View>
    </View>
  );
}

export function Card({ style, children, ...props }) {
  const { colors } = useTheme();
  return (
    <View
      {...props}
      style={[styles.card, { backgroundColor: colors.surface1, borderColor: colors.border }, style]}
    >
      {children}
    </View>
  );
}

/** Safe-area page with optional scrolling, pull-to-refresh and keyboard avoidance. */
export function Screen({
  children,
  scroll = true,
  refreshing,
  onRefresh,
  style,
  contentStyle,
  edges = ['top', 'left', 'right'],
}) {
  const { colors } = useTheme();
  const kb = useKeyboardInset();
  // Always keep clear of the system navigation bar at the bottom: the app draws edge to
  // edge, so with three-button navigation the last button would sit under it. The safe
  // area view only pads by the part that actually overlaps (0 above a tab bar).
  const safeEdges = edges.includes('bottom') ? edges : [...edges, 'bottom'];
  const body = scroll ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[{ padding: SPACE(5), paddingBottom: SPACE(10) }, contentStyle]}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1, padding: SPACE(5) }, contentStyle]}>{children}</View>
  );
  return (
    <SafeAreaView edges={safeEdges} style={[{ flex: 1, backgroundColor: colors.bg }, style]}>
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
          {body}
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

export function Loading() {
  const { colors } = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: colors.bg }]}>
      <ActivityIndicator size="large" color={colors.primary} accessibilityLabel="Loading" />
    </View>
  );
}

/**
 * First screen while the app checks who is signed in. It continues the native splash screen
 * (same background, the emblem in the same place and size), so the hand-over is seamless.
 */
export function Startup() {
  return (
    <View style={[styles.center, { backgroundColor: '#050505' }]} testID="startup">
      <Image
        source={require('../assets/emblem.png')}
        style={{ width: 160, height: 160 }}
        accessibilityLabel="The Nine Energy"
      />
      <ActivityIndicator
        color="#FBBC04"
        style={{ position: 'absolute', bottom: 64 }}
        accessibilityLabel="Loading"
      />
    </View>
  );
}

export function LinkText({ children, onPress, style }) {
  const { colors } = useTheme();
  return (
    <Text
      accessibilityRole="link"
      onPress={onPress}
      style={[{ color: colors.primaryInk, fontWeight: '600' }, style]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  logoText: { fontWeight: '900', letterSpacing: 0.5, lineHeight: undefined },
  button: {
    minHeight: 52,
    borderRadius: RADIUS.pill,
    borderWidth: 1.5,
    paddingHorizontal: SPACE(5),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 16, fontWeight: '700' },
  inputBox: {
    minHeight: 52,
    borderRadius: RADIUS.input,
    borderWidth: 1,
    paddingHorizontal: SPACE(3.5),
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: { flex: 1, fontSize: 16, paddingVertical: SPACE(3) },
  callout: {
    flexDirection: 'row',
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: RADIUS.input,
    padding: SPACE(3.5),
    marginBottom: SPACE(4),
  },
  card: { borderWidth: 1, borderRadius: RADIUS.card, padding: SPACE(4) },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
