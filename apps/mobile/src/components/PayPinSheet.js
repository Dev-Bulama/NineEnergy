import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import Sheet from './Sheet';
import PinPad, { PinDots } from './PinPad';
import Checkbox from './Checkbox';
import { Button, Callout, T } from './ui';
import { newIdempotencyKey } from '../lib/catalogue';
import {
  biometryLabel,
  biometryType,
  clearBiometricPin,
  hasBiometricPin,
  readBiometricPin,
  saveBiometricPin,
} from '../auth/biometricPin';
import { SPACE, useTheme } from '../theme';

export const isPinError = (e) => ['PIN_INVALID', 'PIN_LOCKED', 'PIN_NOT_SET'].includes(e?.code);

/**
 * Confirm a payment with the 4-digit PIN, or with fingerprint / Face ID once turned on.
 * `pay({ pin, key })` resolves truthy on success. One idempotency key per opening, so a
 * retry after a dropped connection can never charge twice.
 */
export default function PayPinSheet({
  open,
  onClose,
  title,
  subtitle,
  hasPin,
  onSetPin,
  pay,
  pending,
  error,
}) {
  const { colors } = useTheme();
  const [pin, setPin] = useState('');
  const [bio, setBio] = useState(null); // biometry type when a PIN is saved behind it
  const [canBio, setCanBio] = useState(null); // biometry type the device supports
  const [remember, setRemember] = useState(false);
  const key = useRef(null);
  const busy = useRef(false);

  useEffect(() => {
    if (!open) return;
    key.current = newIdempotencyKey();
    setPin('');
    (async () => {
      const type = await biometryType();
      setCanBio(type);
      setBio(type && (await hasBiometricPin()) ? type : null);
    })();
  }, [open]);

  const submit = async (p, fromBio) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const ok = await pay({ pin: p, key: key.current });
      if (ok && !fromBio && remember && canBio) await saveBiometricPin(p).catch(() => {});
      if (!ok) setPin('');
    } finally {
      busy.current = false;
    }
  };

  // A PIN that stopped working (changed on the website) must not be offered again.
  useEffect(() => {
    if (error?.code === 'PIN_INVALID' || error?.code === 'PIN_LOCKED') {
      clearBiometricPin();
      setBio(null);
    }
  }, [error]);

  const useBio = async () => {
    const saved = await readBiometricPin('Confirm payment');
    if (saved) submit(saved, true);
  };

  const onDigits = (v) => {
    setPin(v);
    if (v.length === 4) submit(v, false);
  };

  const pinError = isPinError(error) ? error.message : null;
  const other =
    error && !pinError ? Object.values(error.fields || {}).find(Boolean) || error.message : null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      dismissible={!pending}
      testID="pay-sheet"
    >
      {!hasPin ? (
        <>
          <Callout tone="warning">Set a 4-digit transaction PIN before you pay.</Callout>
          <Button title="Set PIN" onPress={onSetPin} />
        </>
      ) : (
        <View>
          {other && <Callout tone="danger">{other}</Callout>}
          <T variant="muted" style={{ textAlign: 'center' }}>
            {pending ? 'Paying…' : 'Enter your transaction PIN'}
          </T>
          <PinDots length={pin.length} error={Boolean(pinError)} />
          {pinError && (
            <T
              variant="small"
              color={colors.danger}
              style={{ textAlign: 'center', marginBottom: SPACE(2) }}
              accessibilityLiveRegion="polite"
            >
              {pinError}
            </T>
          )}
          <PinPad value={pin} onChange={onDigits} disabled={pending} bio={bio} onBio={useBio} />
          {canBio && !bio && (
            <View style={{ marginTop: SPACE(3) }}>
              <Checkbox
                checked={remember}
                onChange={setRemember}
                label={`Use ${biometryLabel(canBio)} next time`}
              >
                <T>{`Use ${biometryLabel(canBio)} next time`}</T>
              </Checkbox>
            </View>
          )}
          <Pressable
            onPress={onSetPin}
            accessibilityRole="link"
            style={{ alignSelf: 'center', padding: SPACE(2) }}
          >
            <T color={colors.primaryInk} style={{ fontWeight: '600' }}>
              Forgot PIN?
            </T>
          </Pressable>
        </View>
      )}
    </Sheet>
  );
}
