import { useRouter } from 'expo-router';
import { usePreventScreenCapture } from '@/lib/screen-capture';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { AppText, Button, Screen } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-gate';
import { getPinConfig, savePin, verifyPin, type PinConfig } from '@/features/auth/pin';
import { PinDots, PinPad } from '@/features/auth/pin-pad';
import { useTheme } from '@/theme';

type Step = 'current' | 'new' | 'confirm' | 'done';

export default function ChangePinScreen() {
  usePreventScreenCapture();
  const theme = useTheme();
  const router = useRouter();
  const { refresh } = useAuth();
  const [config, setConfig] = useState<PinConfig | null>(null);
  const [step, setStep] = useState<Step>('current');
  const [pin, setPin] = useState('');
  const [first, setFirst] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const current = await getPinConfig();
        if (!active) {
          return;
        }
        setConfig(current);
        setStep(current ? 'current' : 'new');
      } catch (cause) {
        if (active) {
          setError((cause as Error).message);
        }
      } finally {
        if (active) {
          setLoaded(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const pressDigit = (digit: string) => {
    setError(null);
    setPin((current) => (current.length >= 6 ? current : `${current}${digit}`));
  };

  const backspace = () => {
    setError(null);
    setPin((current) => current.slice(0, -1));
  };

  const next = async () => {
    if (step === 'current') {
      if (pin.length < 4) {
        setError('Escribe tu PIN actual.');
        return;
      }
      setSaving(true);
      try {
        if (!(await verifyPin(pin))) {
          setError('PIN actual incorrecto.');
          setPin('');
          return;
        }
        setPin('');
        setStep('new');
      } catch (cause) {
        setError((cause as Error).message);
      } finally {
        setSaving(false);
      }
      return;
    }

    if (step === 'new') {
      if (pin.length < 4) {
        setError('El PIN debe tener al menos 4 dígitos.');
        return;
      }
      setFirst(pin);
      setPin('');
      setStep('confirm');
      return;
    }

    if (step === 'confirm') {
      if (pin !== first) {
        setError('Los PIN no coinciden. Inténtalo de nuevo.');
        setPin('');
        return;
      }
      setSaving(true);
      setError(null);
      try {
        await savePin(first, config?.biometricEnabled ?? false);
        setStep('done');
        // El estado del bloqueo se refresca en segundo plano: si fallara, no
        // debe dejar la pantalla en «Guardando PIN…».
        void refresh().catch(() => undefined);
      } catch (cause) {
        setError((cause as Error).message);
      } finally {
        setSaving(false);
      }
    }
  };

  if (!loaded) {
    return (
      <Screen>
        <AppText variant="bodySmall" muted>
          Cargando…
        </AppText>
      </Screen>
    );
  }

  if (step === 'done') {
    return (
      <Screen scroll>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <AppText variant="title">Seguridad</AppText>
          <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
        </View>
        <View style={{ alignItems: 'center', gap: theme.spacing.md, paddingTop: theme.spacing.xl }}>
          <AppText variant="title" center>
            PIN actualizado
          </AppText>
          <AppText variant="bodySmall" muted center>
            La próxima vez que abras la app en frío se pedirá el nuevo PIN.
          </AppText>
          <Button label="Volver a ajustes" onPress={() => router.back()} fullWidth />
        </View>
      </Screen>
    );
  }

  const title =
    step === 'current'
      ? 'PIN actual'
      : step === 'new'
        ? 'Nuevo PIN'
        : 'Repite el nuevo PIN';
  const description =
    step === 'current'
      ? 'Confirma tu PIN actual para cambiarlo.'
      : step === 'new'
        ? 'Elige entre 4 y 6 dígitos.'
        : 'Escribe el mismo PIN para confirmarlo.';

  return (
    <Screen scroll>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <View style={{ flex: 1 }}>
          <AppText variant="title">Seguridad</AppText>
          <AppText variant="caption" muted>
            Cambiar PIN
          </AppText>
        </View>
        <Button label="Cerrar" variant="ghost" size="md" onPress={() => router.back()} />
      </View>

      <View style={{ alignItems: 'center', gap: theme.spacing.md, paddingTop: theme.spacing.lg }}>
        <AppText variant="subtitle" center>
          {title}
        </AppText>
        <AppText variant="bodySmall" muted center>
          {description}
        </AppText>
        <PinDots length={6} filled={pin.length} />
        {error ? (
          <AppText variant="caption" color="danger" center>
            {error}
          </AppText>
        ) : null}
        <PinPad onDigit={pressDigit} onBackspace={backspace} disabled={saving} />
        <Button
          label={step === 'confirm' ? 'Guardar PIN' : 'Continuar'}
          onPress={() => void next()}
          disabled={pin.length < 4 || saving}
          loading={saving}
          fullWidth
        />
      </View>
    </Screen>
  );
}
