import { Pressable, StyleSheet, View } from 'react-native';
import { Delete, Fingerprint, ScanFace } from './icons';
import { T } from './ui';
import { SPACE, useTheme } from '../theme';

/** Four dots for the digits typed so far. */
export function PinDots({ length, error }) {
  const { colors } = useTheme();
  return (
    <View style={styles.dots} accessible accessibilityLabel={`${length} of 4 digits entered`}>
      {[0, 1, 2, 3].map((i) => (
        <View
          key={i}
          style={[
            styles.dot,
            {
              borderColor: error
                ? colors.danger
                : i < length
                  ? colors.primary
                  : colors.borderStrong,
              backgroundColor:
                i < length ? (error ? colors.danger : colors.primary) : 'transparent',
            },
          ]}
        />
      ))}
    </View>
  );
}

/** Number pad. `bio` shows a fingerprint/face key in the bottom-left corner. */
export default function PinPad({ value, onChange, disabled, bio, onBio }) {
  const { colors } = useTheme();
  const press = (d) => !disabled && value.length < 4 && onChange(value + d);
  const Key = ({ children, onPress, label, testID }) => (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.key,
        { backgroundColor: pressed && onPress ? colors.surface3 : 'transparent' },
      ]}
    >
      {children}
    </Pressable>
  );
  const BioIcon = bio === 'FaceID' || bio === 'Face' ? ScanFace : Fingerprint;
  return (
    <View style={styles.pad}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
        <Key key={d} onPress={() => press(d)} label={d} testID={`pin-key-${d}`}>
          <T style={styles.digit}>{d}</T>
        </Key>
      ))}
      <Key onPress={bio ? onBio : undefined} label={bio ? 'Use biometrics' : ''}>
        {bio ? <BioIcon size={28} color={colors.primary} /> : null}
      </Key>
      <Key onPress={() => press('0')} label="0" testID="pin-key-0">
        <T style={styles.digit}>0</T>
      </Key>
      <Key onPress={() => !disabled && onChange(value.slice(0, -1))} label="Delete">
        <Delete size={26} color={colors.text} />
      </Key>
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', justifyContent: 'center', gap: SPACE(5), marginVertical: SPACE(4) },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  pad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  key: {
    width: '32%',
    height: 62,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 31,
  },
  digit: { fontSize: 28, fontWeight: '600', lineHeight: 34 },
});
