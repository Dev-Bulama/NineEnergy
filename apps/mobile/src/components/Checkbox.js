import { Pressable, View } from 'react-native';
import { Check } from './icons';
import { SPACE, useTheme } from '../theme';
import { T } from './ui';

export default function Checkbox({ checked, onChange, children, error, testID, label }) {
  const { colors } = useTheme();
  return (
    <View style={{ marginBottom: SPACE(4) }}>
      <Pressable
        testID={testID}
        onPress={() => onChange(!checked)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={label}
        hitSlop={6}
        style={{ flexDirection: 'row', alignItems: 'flex-start' }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            borderWidth: 2,
            borderColor: error ? colors.danger : checked ? colors.primary : colors.borderStrong,
            backgroundColor: checked ? colors.primary : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
            marginRight: SPACE(3),
            marginTop: 1,
          }}
        >
          {checked && <Check size={16} color={colors.onPrimary} strokeWidth={3} />}
        </View>
        <View style={{ flex: 1 }}>{children}</View>
      </Pressable>
      {error && (
        <T variant="small" color={colors.danger} style={{ marginTop: SPACE(1), marginLeft: 36 }}>
          {error}
        </T>
      )}
    </View>
  );
}
