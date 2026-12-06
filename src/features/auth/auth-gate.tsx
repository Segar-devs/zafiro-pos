import { usePreventScreenCapture } from '@/lib/screen-capture';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type PropsWithChildren,
} from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText, Button } from '@/components/ui';
import { useTheme } from '@/theme';

import {
  ACTIVATION_PIN,
  authenticateBiometric,
  canUseBiometrics,
  clearPinFailures,
  getPinConfig,
  getPinLockout,
  isActivated,
  markActivated,
  recordPinFailure,
  savePin,
  verifyPin,
  type PinConfig,
} from './pin';
import { PinDots, PinPad } from './pin-pad';

interface AuthContextValue {
  pinActive: boolean;
  biometricEnabled: boolean;
  biometricAvailable: boolean;
  lock: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe usarse dentro de AuthGate');
  }
  return context;
}

type Status = 'loading' | 'activation' | 'setup' | 'locked' | 'unlocked' | 'error';

export function AuthGate({ children }: PropsWithChildren) {
  const theme = useTheme();
  const [status, setStatus] = useState<Status>('loading');
  const [config, setConfig] = useState<PinConfig | null>(null);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [pin, biometric, activated] = await Promise.all([
          getPinConfig(),
          canUseBiometrics(),
          isActivated(),
        ]);
        if (!active) {
          return;
        }
        setConfig(pin);
        setBiometricAvailable(biometric);
        setStatus(!activated ? 'activation' : pin ? 'locked' : 'unlocked');
      } catch (cause) {
        if (active) {
          setError((cause as Error).message);
          setStatus('error');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const refresh = async () => {
    const [pin, biometric, activated] = await Promise.all([
      getPinConfig(),
      canUseBiometrics(),
      isActivated(),
    ]);
    setConfig(pin);
    setBiometricAvailable(biometric);
    if (!activated) {
      setStatus('activation');
      return;
    }
    setStatus((current) => {
      if (!pin) {
        return 'unlocked';
      }
      return current === 'locked' ? 'locked' : 'unlocked';
    });
  };

  if (status === 'loading') {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: theme.colors.bg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <AppText variant="bodySmall" muted>
          Protegiendo la caja…
        </AppText>
      </SafeAreaView>
    );
  }

  if (status === 'error') {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: theme.colors.bg,
          alignItems: 'center',
          justifyContent: 'center',
          padding: theme.spacing.xl,
          gap: theme.spacing.md,
        }}
      >
        <AppText variant="title" center>
          No se pudo abrir el bloqueo
        </AppText>
        <AppText variant="bodySmall" muted center>
          {error ?? 'Error desconocido'}
        </AppText>
      </SafeAreaView>
    );
  }

  if (status === 'activation') {
    return (
      <ActivationScreen
        onDone={() => setStatus(config ? 'locked' : 'unlocked')}
      />
    );
  }

  if (status === 'setup') {
    return (
      <SetupScreen
        biometricAvailable={biometricAvailable}
        onDone={(pin) => {
          setConfig(pin);
          setStatus('unlocked');
        }}
      />
    );
  }

  if (status === 'locked' && config) {
    return (
      <LockScreen
        config={config}
        biometricAvailable={biometricAvailable}
        onUnlock={() => setStatus('unlocked')}
      />
    );
  }

  return (
    <AuthContext.Provider
      value={{
        pinActive: config !== null,
        biometricEnabled: config?.biometricEnabled ?? false,
        biometricAvailable,
        lock: () => {
          if (config) {
            setStatus('locked');
          }
        },
        refresh,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

function AuthLayout({ children }: PropsWithChildren) {
  const theme = useTheme();
  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={{ flex: 1, backgroundColor: theme.colors.bg }}
    >
      <View
        style={{
          flex: 1,
          paddingHorizontal: theme.layout.screenPadding,
          paddingVertical: theme.spacing.xl,
          justifyContent: 'center',
          alignItems: 'center',
          gap: theme.spacing.lg,
        }}
      >
        {children}
      </View>
    </SafeAreaView>
  );
}

function ActivationScreen({ onDone }: { onDone: () => void }) {
  usePreventScreenCapture();
  const theme = useTheme();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const verify = async (value: string) => {
    setChecking(true);
    setError(null);
    try {
      if (value === ACTIVATION_PIN) {
        await markActivated();
        onDone();
        return;
      }
      setError('Código incorrecto. Inténtalo de nuevo.');
      setPin('');
    } catch (cause) {
      setError((cause as Error).message);
      setPin('');
    } finally {
      setChecking(false);
    }
  };

  const pressDigit = (digit: string) => {
    if (checking) {
      return;
    }
    setError(null);
    const next = `${pin}${digit}`.slice(0, 6);
    setPin(next);
    if (next.length === 6) {
      void verify(next);
    }
  };

  return (
    <AuthLayout>
      <View style={{ alignItems: 'center', gap: theme.spacing.sm }}>
        <AppText variant="caption" muted>
          Zafiro POS
        </AppText>
        <AppText variant="title" center>
          Activa la app
        </AppText>
        <AppText variant="bodySmall" muted center>
          Ingresa el código de instalación de 6 dígitos. Se pide solo esta vez.
        </AppText>
      </View>

      <PinDots length={6} filled={pin.length} />

      {checking ? (
        <AppText variant="caption" muted center>
          Verificando…
        </AppText>
      ) : error ? (
        <AppText variant="caption" color="danger" center>
          {error}
        </AppText>
      ) : null}

      <PinPad
        onDigit={pressDigit}
        onBackspace={() => {
          if (!checking) {
            setError(null);
            setPin((current) => current.slice(0, -1));
          }
        }}
        disabled={checking}
      />
    </AuthLayout>
  );
}

function SetupScreen({
  biometricAvailable,
  onDone,
}: {
  biometricAvailable: boolean;
  onDone: (config: PinConfig) => void;
}) {
  usePreventScreenCapture();
  const theme = useTheme();
  const [step, setStep] = useState<'create' | 'confirm' | 'biometric'>('create');
  const [pin, setPin] = useState('');
  const [first, setFirst] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const pressDigit = (digit: string) => {
    setError(null);
    setPin((current) => (current.length >= 6 ? current : `${current}${digit}`));
  };

  const backspace = () => {
    setError(null);
    setPin((current) => current.slice(0, -1));
  };

  const next = () => {
    if (pin.length < 4) {
      setError('El PIN debe tener al menos 4 dígitos.');
      return;
    }
    if (step === 'create') {
      setFirst(pin);
      setPin('');
      setStep('confirm');
      return;
    }
    if (pin !== first) {
      setError('Los PIN no coinciden. Inténtalo de nuevo.');
      setPin('');
      return;
    }
    if (biometricAvailable) {
      setStep('biometric');
      return;
    }
    void finish(false);
  };

  const finish = async (biometric: boolean) => {
    setSaving(true);
    setError(null);
    try {
      await savePin(first, biometric);
      onDone({ length: first.length, biometricEnabled: biometric });
    } catch (cause) {
      setError((cause as Error).message);
      setSaving(false);
    }
  };

  if (step === 'biometric') {
    return (
      <AuthLayout>
        <View style={{ alignItems: 'center', gap: theme.spacing.sm }}>
          <AppText variant="title" center>
            Activa la huella
          </AppText>
          <AppText variant="bodySmall" muted center>
            Podrás desbloquear la caja sin escribir el PIN. Siempre puedes usar el
            PIN como respaldo.
          </AppText>
        </View>
        <View style={{ width: '100%', gap: theme.spacing.md }}>
          <Button
            label="Activar huella"
            icon="finger-print-outline"
            onPress={() => void finish(true)}
            loading={saving}
            fullWidth
          />
          <Button
            label="Ahora no"
            variant="secondary"
            onPress={() => void finish(false)}
            disabled={saving}
            fullWidth
          />
        </View>
        {error ? (
          <AppText variant="caption" color="danger" center>
            {error}
          </AppText>
        ) : null}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <View style={{ alignItems: 'center', gap: theme.spacing.sm }}>
        <AppText variant="caption" muted>
          Zafiro POS
        </AppText>
        <AppText variant="title" center>
          {step === 'create' ? 'Crea tu PIN' : 'Repite el PIN'}
        </AppText>
        <AppText variant="bodySmall" muted center>
          {step === 'create'
            ? 'Protege la caja con 4 a 6 dígitos.'
            : 'Escribe el mismo PIN para confirmarlo.'}
        </AppText>
      </View>

      <PinDots length={6} filled={pin.length} />

      {error ? (
        <AppText variant="caption" color="danger" center>
          {error}
        </AppText>
      ) : null}

      <PinPad onDigit={pressDigit} onBackspace={backspace} disabled={saving} />

      <View style={{ width: '100%', gap: theme.spacing.sm }}>
        <Button
          label={step === 'create' ? 'Continuar' : 'Confirmar PIN'}
          onPress={next}
          disabled={pin.length < 4 || saving}
          loading={saving}
          fullWidth
        />
        {step === 'confirm' ? (
          <Button
            label="Cambiar PIN"
            variant="ghost"
            size="md"
            onPress={() => {
              setStep('create');
              setFirst('');
              setPin('');
              setError(null);
            }}
            disabled={saving}
            fullWidth
          />
        ) : null}
      </View>
    </AuthLayout>
  );
}

function LockScreen({
  config,
  biometricAvailable,
  onUnlock,
}: {
  config: PinConfig;
  biometricAvailable: boolean;
  onUnlock: () => void;
}) {
  usePreventScreenCapture();
  const theme = useTheme();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [bioChecking, setBioChecking] = useState(false);
  const [blockedUntil, setBlockedUntil] = useState(0);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let active = true;
    getPinLockout()
      .then((lock) => {
        if (active) {
          setBlockedUntil(lock.blockedUntil);
          setNow(Date.now());
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (blockedUntil <= Date.now()) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [blockedUntil]);

  const blocked = now < blockedUntil;
  const remaining = Math.max(1, Math.ceil((blockedUntil - now) / 1000));

  const check = async (value: string) => {
    setChecking(true);
    setError(null);
    try {
      if (await verifyPin(value)) {
        await clearPinFailures();
        onUnlock();
        return;
      }
      const lock = await recordPinFailure();
      setPin('');
      if (lock.blockedUntil > Date.now()) {
        setBlockedUntil(lock.blockedUntil);
        setNow(Date.now());
        setError('Demasiados intentos. Espera 30 segundos.');
      } else {
        setError('PIN incorrecto. Inténtalo de nuevo.');
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setChecking(false);
    }
  };

  const pressDigit = (digit: string) => {
    if (checking || blocked) {
      return;
    }
    setError(null);
    const nextPin = `${pin}${digit}`.slice(0, config.length);
    setPin(nextPin);
    if (nextPin.length === config.length) {
      void check(nextPin);
    }
  };

  const backspace = () => {
    if (checking || blocked) {
      return;
    }
    setError(null);
    setPin((current) => current.slice(0, -1));
  };

  const unlockWithBiometric = async () => {
    if (bioChecking || blocked) {
      return;
    }
    setBioChecking(true);
    setError(null);
    try {
      if (await authenticateBiometric()) {
        await clearPinFailures();
        onUnlock();
        return;
      }
      setError('No se pudo verificar la huella. Usa el PIN.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBioChecking(false);
    }
  };

  return (
    <AuthLayout>
      <View style={{ alignItems: 'center', gap: theme.spacing.sm }}>
        <AppText variant="caption" muted>
          Zafiro POS
        </AppText>
        <AppText variant="title" center>
          Ingresa tu PIN
        </AppText>
        <AppText variant="bodySmall" muted center>
          La caja se bloquea al abrir la app, no al pasar a segundo plano.
        </AppText>
      </View>

      <PinDots length={config.length} filled={pin.length} />

      {blocked ? (
        <AppText variant="caption" color="danger" center>
          Espera {remaining} s antes de intentar de nuevo.
        </AppText>
      ) : checking ? (
        <AppText variant="caption" muted center>
          Verificando…
        </AppText>
      ) : error ? (
        <AppText variant="caption" color="danger" center>
          {error}
        </AppText>
      ) : null}

      <PinPad
        onDigit={pressDigit}
        onBackspace={backspace}
        disabled={checking || blocked || bioChecking}
      />

      {config.biometricEnabled && biometricAvailable ? (
        <Button
          label="Usar huella"
          variant="secondary"
          icon="finger-print-outline"
          onPress={() => void unlockWithBiometric()}
          loading={bioChecking}
          disabled={checking || blocked}
          fullWidth
        />
      ) : null}
    </AuthLayout>
  );
}
