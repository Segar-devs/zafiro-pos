import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Pressable, Switch, View } from 'react-native';

import { AppText, Button, Card, Chip, Field, Screen } from '@/components/ui';
import { useDatabase } from '@/data/provider';
import { isDatabaseEncrypted } from '@/data/expo-driver';
import { saveBusiness, type BusinessPatch } from '@/data/repositories/business';
import {
  createCategory,
  deleteCategory,
} from '@/data/repositories/categories';
import { convertAllMoney } from '@/data/repositories/currency';
import { convertProductPrices } from '@/data/repositories/products';
import type { Currency, CurrencyMode } from '@/domain/money';
import { useAuth } from '@/features/auth/auth-gate';
import { authenticateBiometric, clearPin, setBiometricEnabled } from '@/features/auth/pin';
import { useCategories } from '@/features/catalog/use-products';
import { useCart } from '@/features/sales/cart';
import { useBusiness } from '@/features/settings/use-business';
import { restoreBackup, shareBackup } from '@/lib/backup';
import { createPortableBackup, restorePortableBackup } from '@/lib/portable-backup';
import {
  clearSavedPrinter,
  connectPrinter,
  disconnectPrinter,
  getSavedPrinter,
  isPrinterAvailable,
  listPrinters,
  printTest,
  savePrinter,
  type PrinterDevice,
} from '@/lib/printer';
import { listAudit, type AuditEntry } from '@/data/audit';
import {
  getAutoBackupInfo,
  runAutoBackup,
  setAutoBackupEnabled,
  shareLatestAutoBackup,
  type AutoBackupInfo,
} from '@/lib/backup';
import { fetchRate, type RateSource } from '@/services/exchange-rate';
import { useTheme } from '@/theme';

function formatRateDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function rateInput(value: number): string {
  const text = value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return text.replace('.', ',');
}

function ToggleRow({
  label,
  description,
  value,
  onValueChange,
}: {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: theme.spacing.md,
        minHeight: 48,
      }}
    >
      <View style={{ flex: 1 }}>
        <AppText variant="label">{label}</AppText>
        {description ? (
          <AppText variant="caption" muted>
            {description}
          </AppText>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: theme.colors.surface3, true: theme.colors.accentSoft }}
        thumbColor={value ? theme.colors.accent : theme.colors.surface}
      />
    </View>
  );
}

function SettingsSection({
  icon,
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${title}. ${summary}`}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.md,
          padding: theme.spacing.lg,
          minHeight: 64,
          opacity: pressed ? 0.75 : 1,
        })}
      >
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: theme.radius.sm,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: theme.colors.accentSoft,
          }}
        >
          <Ionicons name={icon} size={18} color={theme.colors.accent} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText style={{ fontSize: 15, lineHeight: 20, fontWeight: '600' }}>
            {title}
          </AppText>
          <AppText variant="caption" muted numberOfLines={1}>
            {summary}
          </AppText>
        </View>
        <Ionicons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={theme.colors.ink3}
        />
      </Pressable>
      {open ? (
        <View
          style={{
            gap: theme.spacing.md,
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: theme.spacing.lg,
          }}
        >
          {children}
        </View>
      ) : null}
    </Card>
  );
}

export default function SettingsScreen() {
  const theme = useTheme();
  const { mode: themeMode, setMode: setThemeMode } = theme;
  const router = useRouter();
  const { driver, version, bump } = useDatabase();
  const { business, reload } = useBusiness();
  const { categories } = useCategories();
  const cart = useCart();
  const {
    pinActive,
    biometricAvailable,
    biometricEnabled,
    lock,
    refresh: refreshAuth,
  } = useAuth();

  const [initialized, setInitialized] = useState(false);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<CurrencyMode>('USD');
  const [base, setBase] = useState<Currency>('USD');
  const [secondary, setSecondary] = useState<Currency | null>(null);
  const [rate, setRate] = useState('');
  const [rateSource, setRateSource] = useState<'manual' | RateSource>('manual');
  const [rateUpdatedAt, setRateUpdatedAt] = useState<string | null>(null);
  const [rateFrom, setRateFrom] = useState<'bcv' | 'api' | null>(null);
  const [fetching, setFetching] = useState(false);
  const [rateError, setRateError] = useState<string | null>(null);
  const [taxPercent, setTaxPercent] = useState('16');
  const [include, setInclude] = useState(false);
  const [negative, setNegative] = useState(false);
  const [cash, setCash] = useState(false);
  const [header, setHeader] = useState('');
  const [footer, setFooter] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [savedLabel, setSavedLabel] = useState('Ajustes guardados.');
  const [saving, setSaving] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [dataStatus, setDataStatus] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [autoBackup, setAutoBackup] = useState<AutoBackupInfo | null>(null);
  const [portableMode, setPortableMode] = useState<'create' | 'restore' | null>(null);
  const [portablePassword, setPortablePassword] = useState('');
  const [portableConfirm, setPortableConfirm] = useState('');
  const [portableBusy, setPortableBusy] = useState(false);
  const [portableError, setPortableError] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [printer, setPrinter] = useState<PrinterDevice | null>(null);
  const [printerList, setPrinterList] = useState<PrinterDevice[]>([]);
  const [printerBusy, setPrinterBusy] = useState(false);
  const [printerStatus, setPrinterStatus] = useState<string | null>(null);
  const [printerError, setPrinterError] = useState<string | null>(null);
  const [dbEncrypted, setDbEncrypted] = useState(false);
  const [autoSaving, setAutoSaving] = useState(false);
  const [bioSaving, setBioSaving] = useState(false);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [openSection, setOpenSection] = useState<string | null>(null);

  const toggleSection = (key: string) => {
    setOpenSection((current) => (current === key ? null : key));
  };

  useEffect(() => {
    if (business && !initialized) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza el formulario con los ajustes cargados
      setName(business.name);
      setMode(business.currencyMode);
      setBase(business.baseCurrency);
      setSecondary(business.secondaryCurrency);
      const storedRate = business.exchangeRate;
      const officialRate = storedRate
        ? business.baseCurrency === 'VES'
          ? 1 / storedRate
          : storedRate
        : null;
      setRate(officialRate ? rateInput(officialRate) : '');
      setRateSource(business.rateSource);
      setRateUpdatedAt(business.rateUpdatedAt);
      setTaxPercent(String(Math.round(business.taxRate * 100)));
      setInclude(business.pricesIncludeTax);
      setNegative(business.allowNegativeStock);
      setCash(business.cashEnabled);
      setHeader(business.ticketHeader ?? '');
      setFooter(business.ticketFooter ?? '');
      setInitialized(true);
    }
  }, [business, initialized]);

  useEffect(() => {
    let active = true;
    getAutoBackupInfo()
      .then((info) => {
        if (active) {
          setAutoBackup(info);
        }
      })
      .catch(() => undefined);
    isDatabaseEncrypted()
      .then((value) => {
        if (active) {
          setDbEncrypted(value);
        }
      })
      .catch(() => undefined);
    listAudit(driver, 30)
      .then((rows) => {
        if (active) {
          setAudit(rows);
        }
      })
      .catch(() => undefined);
    getSavedPrinter()
      .then((saved) => {
        if (active) {
          setPrinter(saved);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [driver, version]);

  const changeMode = (next: CurrencyMode) => {
    setMode(next);
    setSaved(false);
    if (next === 'USD') {
      setBase('USD');
      setSecondary(null);
    } else if (next === 'VES') {
      setBase('VES');
      setSecondary(null);
    } else {
      if (base === 'USD') {
        setBase('USD');
        setSecondary('VES');
      } else {
        setBase('VES');
        setSecondary('USD');
      }
    }
  };

  const changeBase = (next: Currency) => {
    setBase(next);
    setSaved(false);
    if (secondary === next) {
      setSecondary(next === 'USD' ? 'VES' : 'USD');
    }
  };

  const applyRate = async (source: RateSource) => {
    setRateSource(source);
    setRateError(null);
    setSaved(false);

    if (mode !== 'MIXED' || !secondary || secondary === base) {
      return;
    }

    setFetching(true);
    try {
      const fetched = await fetchRate(source);
      setRate(rateInput(fetched.value));
      setRateUpdatedAt(fetched.updatedAt);
      setRateFrom(fetched.from);
    } catch (cause) {
      setRateError((cause as Error).message);
    } finally {
      setFetching(false);
    }
  };

  const runActivation = async (source: RateSource) => {
    setError(null);
    setRateError(null);
    setSaved(false);
    setFetching(true);
    try {
      const fetched = await fetchRate(source);
      await saveBusiness(driver, {
        currencyMode: 'MIXED',
        baseCurrency: 'USD',
        secondaryCurrency: 'VES',
        exchangeRate: fetched.value,
        rateSource: source,
        rateUpdatedAt: fetched.updatedAt,
      });
      setMode('MIXED');
      setBase('USD');
      setSecondary('VES');
      setRate(rateInput(fetched.value));
      setRateSource(source);
      setRateUpdatedAt(fetched.updatedAt);
      cart.clear();
      setSavedLabel('Tasa automática activada y ajustes guardados.');
      bump();
      setSaved(true);
    } catch (cause) {
      const message = `No se pudo activar la tasa: ${(cause as Error).message}`;
      setError(message);
      setRateError(message);
    } finally {
      setFetching(false);
    }
  };

  const activateAutoRate = (source: RateSource) => {
    Alert.alert(
      'Activar precios en Bs',
      'Se usará USD como moneda base y Bs como moneda secundaria. Los precios actuales del catálogo se interpretarán como USD. ¿Continuar?',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Activar', onPress: () => void runActivation(source) },
      ],
    );
  };

  const performSave = async (
    patch: BusinessPatch,
    options: {
      factor: number | null;
      baseChanged: boolean;
      all?: boolean;
      newBase?: Currency;
      newRate?: number | null;
    },
  ) => {
    setSaving(true);
    try {
      const work = async () => {
        if (options.all && options.factor && options.newBase) {
          await convertAllMoney(
            driver,
            options.factor,
            options.newBase,
            options.newRate ?? null,
            false,
          );
        } else if (options.factor) {
          await convertProductPrices(driver, options.factor, false);
        }
        await saveBusiness(driver, patch);
      };
      if (options.all || options.factor) {
        await driver.transaction(work);
      } else {
        await work();
      }
      if (options.baseChanged) {
        cart.clear();
      }
      bump();
      setSavedLabel(
        options.all
          ? 'Historial convertido a la nueva moneda y ajustes guardados.'
          : options.factor
            ? 'Precios convertidos y ajustes guardados.'
            : 'Ajustes guardados.',
      );
      setSaved(true);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    setError(null);
    setSaved(false);
    const rateOfficial = Number(String(rate).replace(',', '.'));
    const rateApplied =
      Number.isFinite(rateOfficial) && rateOfficial > 0
        ? base === 'VES'
          ? 1 / rateOfficial
          : rateOfficial
        : 0;
    const taxValue = Number(String(taxPercent).replace(',', '.')) / 100;

    if (!Number.isFinite(taxValue) || taxValue < 0 || taxValue > 1) {
      setError('El IVA debe estar entre 0 y 100 %.');
      return;
    }
    if (mode === 'MIXED') {
      if (!secondary || secondary === base) {
        setError('Elige una moneda secundaria distinta.');
        return;
      }
      if (!Number.isFinite(rateOfficial) || rateOfficial <= 0) {
        setError(
          rateSource === 'manual'
            ? 'La tasa oficial debe ser mayor que 0.'
            : 'Pulsa «Actualizar ahora» para obtener la tasa.',
        );
        return;
      }
    }

    const oldBase = business?.baseCurrency;
    const newBase: Currency =
      mode === 'MIXED' ? base : mode === 'VES' ? 'VES' : 'USD';

    const patch: BusinessPatch = {
      name: name.trim() || 'Mi negocio',
      currencyMode: mode,
      baseCurrency: base,
      secondaryCurrency: mode === 'MIXED' ? secondary : null,
      exchangeRate: rateApplied > 0 ? rateApplied : business?.exchangeRate ?? null,
      rateSource,
      rateUpdatedAt,
      taxRate: taxValue,
      pricesIncludeTax: include,
      allowNegativeStock: negative,
      cashEnabled: cash,
      ticketHeader: header.trim() || null,
      ticketFooter: footer.trim() || null,
    };

    if (oldBase && oldBase !== newBase) {
      if (!Number.isFinite(rateOfficial) || rateOfficial <= 0) {
        setError(
          'Primero actualiza la tasa BCV/Euro para convertir los precios a la nueva moneda.',
        );
        return;
      }
      const [sales, cashSessions, expenses, returns] = await Promise.all([
        driver.get<{ count: number }>('SELECT COUNT(*) AS count FROM sales'),
        driver.get<{ count: number }>('SELECT COUNT(*) AS count FROM cash_sessions'),
        driver.get<{ count: number }>('SELECT COUNT(*) AS count FROM expenses'),
        driver.get<{ count: number }>('SELECT COUNT(*) AS count FROM sale_returns'),
      ]);
      const hasHistory =
        (sales?.count ?? 0) > 0 ||
        (cashSessions?.count ?? 0) > 0 ||
        (expenses?.count ?? 0) > 0 ||
        (returns?.count ?? 0) > 0;

      const factor = oldBase === 'USD' ? rateOfficial : 1 / rateOfficial;
      const newRate = mode === 'MIXED' ? rateApplied : null;

      if (hasHistory) {
        Alert.alert(
          'Convertir historial',
          `Vas a cambiar de ${oldBase} a ${newBase}. Se convertirán también las ventas, pagos, fiados, cajas, gastos y devoluciones a la nueva moneda con la tasa ${rateOfficial}. Los tickets antiguos cambiarán de moneda.\n\nHaz una copia de seguridad antes si quieres conservar los importes originales.`,
          [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Convertir todo',
              style: 'destructive',
              onPress: () =>
                void performSave(patch, {
                  factor,
                  baseChanged: true,
                  all: true,
                  newBase,
                  newRate,
                }),
            },
          ],
        );
        return;
      }

      Alert.alert(
        'Convertir precios',
        `Vas a cambiar de ${oldBase} a ${newBase}. ¿Convertir precios y costos del catálogo con la tasa ${rateOfficial}?\n\n«Solo cambiar» deja los números tal cual, útil si ya están en ${newBase}.`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Solo cambiar',
            onPress: () =>
              void performSave(patch, { factor: null, baseChanged: true }),
          },
          {
            text: 'Convertir',
            onPress: () => void performSave(patch, { factor, baseChanged: true }),
          },
        ],
      );
      return;
    }

    await performSave(patch, { factor: null, baseChanged: false });
  };

  const addCategory = async () => {
    if (newCategory.trim().length < 2) {
      return;
    }
    try {
      await createCategory(driver, { name: newCategory.trim() });
      setNewCategory('');
      bump();
    } catch (cause) {
      setError((cause as Error).message);
    }
  };

  const removeCategory = (id: string, label: string) => {
    Alert.alert('Borrar categoría', `Se quitará «${label}» del catálogo.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteCategory(driver, id);
            bump();
          } catch {
            setError('No se puede borrar: hay productos en esa categoría.');
          }
        },
      },
    ]);
  };

  const toggleAutoBackup = async (enabled: boolean) => {
    setDataError(null);
    setDataStatus(null);
    setAutoSaving(true);
    try {
      await setAutoBackupEnabled(enabled);
      if (enabled) {
        await runAutoBackup(driver, true);
      }
      setAutoBackup(await getAutoBackupInfo());
      setDataStatus(enabled ? 'Copia automática activada.' : 'Copia automática desactivada.');
    } catch (cause) {
      setDataError((cause as Error).message);
    } finally {
      setAutoSaving(false);
    }
  };

  const shareAuto = async () => {
    setDataError(null);
    setDataStatus(null);
    try {
      await shareLatestAutoBackup();
      setDataStatus('Copia automática compartida.');
    } catch (cause) {
      setDataError((cause as Error).message);
    }
  };

  const backup = async () => {
    setDataError(null);
    setDataStatus(null);
    setBackingUp(true);
    try {
      await shareBackup(driver);
      setDataStatus('Copia generada. Elige dónde guardarla o compartirla.');
    } catch (cause) {
      setDataError((cause as Error).message);
    } finally {
      setBackingUp(false);
    }
  };

  const restore = async () => {
    setDataError(null);
    setDataStatus(null);
    setRestoring(true);
    try {
      const name = await restoreBackup(driver);
      if (!name) {
        return;
      }
      await reload();
      setInitialized(false);
      bump();
      setDataStatus(`Copia restaurada: ${name}.`);
    } catch (cause) {
      setDataError((cause as Error).message);
    } finally {
      setRestoring(false);
    }
  };

  const confirmRestore = () => {
    Alert.alert(
      'Restaurar copia de seguridad',
      'Se reemplazarán todos los datos actuales (ventas, productos, clientes, caja y ajustes) por los de la copia. Esta acción no se puede deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Restaurar', style: 'destructive', onPress: () => void restore() },
      ],
    );
  };

  const startPortable = (mode: 'create' | 'restore') => {
    setPortableMode(mode);
    setPortablePassword('');
    setPortableConfirm('');
    setPortableError(null);
  };

  const startPortableCancel = () => {
    setPortableMode(null);
    setPortablePassword('');
    setPortableConfirm('');
    setPortableError(null);
  };

  const loadPrinters = async () => {
    setPrinterError(null);
    setPrinterStatus(null);
    setPrinterBusy(true);
    try {
      const devices = await listPrinters();
      setPrinterList(devices);
      if (devices.length === 0) {
        setPrinterError(
          'No hay impresoras vinculadas. Empareja la impresora en los ajustes de Bluetooth del teléfono.',
        );
      }
    } catch (cause) {
      setPrinterError((cause as Error).message);
    } finally {
      setPrinterBusy(false);
    }
  };

  const choosePrinter = async (device: PrinterDevice) => {
    setPrinterError(null);
    setPrinterStatus(null);
    setPrinterBusy(true);
    try {
      await connectPrinter(device.address);
      await savePrinter(device);
      setPrinter(device);
      setPrinterList([]);
      setPrinterStatus(`Conectada: ${device.name}`);
    } catch (cause) {
      setPrinterError((cause as Error).message);
    } finally {
      setPrinterBusy(false);
    }
  };

  const testPrinter = async () => {
    if (!printer) {
      return;
    }
    setPrinterError(null);
    setPrinterStatus(null);
    setPrinterBusy(true);
    try {
      await connectPrinter(printer.address);
      await printTest(business?.name ?? 'Zafiro POS');
      setPrinterStatus('Prueba enviada. Revisa el papel.');
    } catch (cause) {
      setPrinterError((cause as Error).message);
    } finally {
      setPrinterBusy(false);
    }
  };

  const forgetPrinter = async () => {
    await disconnectPrinter();
    await clearSavedPrinter();
    setPrinter(null);
    setPrinterList([]);
    setPrinterStatus(null);
    setPrinterError(null);
  };

  const runPortable = async () => {
    if (portableBusy || !portableMode) {
      return;
    }
    setPortableError(null);
    if (portablePassword.trim().length < 8) {
      setPortableError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (portableMode === 'create' && portablePassword !== portableConfirm) {
      setPortableError('Las contraseñas no coinciden.');
      return;
    }
    setPortableBusy(true);
    try {
      if (portableMode === 'create') {
        await createPortableBackup(driver, portablePassword);
        setDataStatus('Copia portable creada. Guárdala fuera del teléfono.');
      } else {
        const bytes = await restorePortableBackup(driver, portablePassword);
        if (bytes > 0) {
          await reload();
          setInitialized(false);
          bump();
          setDataStatus('Copia portable restaurada.');
        }
      }
      setPortableMode(null);
      setPortablePassword('');
      setPortableConfirm('');
    } catch (cause) {
      setPortableError((cause as Error).message);
    } finally {
      setPortableBusy(false);
    }
  };

  const toggleBiometric = async (enabled: boolean) => {
    setSecurityError(null);
    if (!enabled) {
      setBioSaving(true);
      try {
        await setBiometricEnabled(false);
        await refreshAuth();
      } catch (cause) {
        setSecurityError((cause as Error).message);
      } finally {
        setBioSaving(false);
      }
      return;
    }

    setBioSaving(true);
    try {
      if (!(await authenticateBiometric())) {
        setSecurityError('No se pudo verificar la huella. Inténtalo de nuevo.');
        return;
      }
      await setBiometricEnabled(true);
      await refreshAuth();
    } catch (cause) {
      setSecurityError((cause as Error).message);
    } finally {
      setBioSaving(false);
    }
  };

  const disablePin = async () => {
    setSecurityError(null);
    setBioSaving(true);
    try {
      await clearPin();
      await refreshAuth();
    } catch (cause) {
      setSecurityError((cause as Error).message);
    } finally {
      setBioSaving(false);
    }
  };

  const confirmDisablePin = () => {
    Alert.alert(
      'Desactivar PIN y huella',
      'La app abrirá directamente sin pedir PIN ni huella. Podrás volver a activarlos cuando quieras.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Desactivar',
          style: 'destructive',
          onPress: () => void disablePin(),
        },
      ],
    );
  };

  if (!business) {
    return (
      <Screen>
        <AppText variant="bodySmall" muted>
          Cargando…
        </AppText>
      </Screen>
    );
  }

  const themeLabel =
    themeMode === 'light' ? 'Claro' : themeMode === 'dark' ? 'Oscuro' : 'Sistema';
  const currencySummary =
    mode === 'USD'
      ? 'Solo USD'
      : mode === 'VES'
        ? 'Solo Bs'
        : `Base ${base} · ${rate ? `${rate} Bs/USD` : 'sin tasa'}`;
  const dataSummary = autoBackup?.lastAt
    ? `Última copia: ${formatRateDate(autoBackup.lastAt)}`
    : 'Copias manuales y automáticas';

  return (
    <Screen scroll>
      <View>
        <AppText variant="title">Ajustes</AppText>
        <AppText variant="caption" muted>
          Toca una sección para configurarla.
        </AppText>
      </View>

      <SettingsSection
        icon="storefront-outline"
        title="Negocio"
        summary={name.trim() || 'Sin nombre'}
        open={openSection === 'negocio'}
        onToggle={() => toggleSection('negocio')}
      >
        <Field label="Nombre" value={name} onChangeText={setName} placeholder="Mi negocio" />
        <Field
          label="Cabecera del ticket (opcional)"
          value={header}
          onChangeText={setHeader}
          placeholder="Dirección, teléfono…"
          multiline
        />
        <Field
          label="Pie del ticket (opcional)"
          value={footer}
          onChangeText={setFooter}
          placeholder="¡Gracias por su compra!"
          multiline
        />
      </SettingsSection>

      <SettingsSection
        icon="color-palette-outline"
        title="Apariencia"
        summary={`Modo ${themeLabel.toLowerCase()}`}
        open={openSection === 'apariencia'}
        onToggle={() => toggleSection('apariencia')}
      >
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
          <Chip
            label="Claro"
            selected={themeMode === 'light'}
            onPress={() => setThemeMode('light')}
          />
          <Chip
            label="Oscuro"
            selected={themeMode === 'dark'}
            onPress={() => setThemeMode('dark')}
          />
          <Chip
            label="Sistema"
            selected={themeMode === 'system'}
            onPress={() => setThemeMode('system')}
          />
        </View>
        <AppText variant="caption" muted>
          El modo oscuro usa la misma paleta zafiro con fondos profundos.
        </AppText>
      </SettingsSection>

      <SettingsSection
        icon="swap-horizontal-outline"
        title="Moneda y tasa"
        summary={currencySummary}
        open={openSection === 'moneda'}
        onToggle={() => toggleSection('moneda')}
      >
        <AppText variant="label" muted>
          Moneda de trabajo
        </AppText>
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
          <Chip label="USD" selected={mode === 'USD'} onPress={() => changeMode('USD')} />
          <Chip label="Bs" selected={mode === 'VES'} onPress={() => changeMode('VES')} />
          <Chip label="Mixto" selected={mode === 'MIXED'} onPress={() => changeMode('MIXED')} />
        </View>

        {mode === 'MIXED' ? (
          <>
            <View style={{ gap: theme.spacing.sm }}>
              <AppText variant="label" muted>
                Moneda base (precios)
              </AppText>
              <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
                <Chip label="USD" selected={base === 'USD'} onPress={() => changeBase('USD')} />
                <Chip label="Bs" selected={base === 'VES'} onPress={() => changeBase('VES')} />
              </View>
            </View>
            <View style={{ gap: theme.spacing.sm }}>
              <AppText variant="label" muted>
                Moneda secundaria (se muestra)
              </AppText>
              <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
                <Chip
                  label="USD"
                  selected={secondary === 'USD'}
                  onPress={() => {
                    setSecondary('USD');
                    setSaved(false);
                  }}
                />
                <Chip
                  label="Bs"
                  selected={secondary === 'VES'}
                  onPress={() => {
                    setSecondary('VES');
                    setSaved(false);
                  }}
                />
              </View>
            </View>
            <AppText variant="caption" muted>
              Los precios se cargan en {base} y se muestran también en{' '}
              {secondary ?? 'la otra moneda'} con la tasa de abajo.
            </AppText>
          </>
        ) : (
          <AppText variant="caption" muted>
            Se usará {mode === 'USD' ? 'USD' : 'Bs'} en precios, cobros y tickets.
          </AppText>
        )}
        <View style={{ height: 1, backgroundColor: theme.colors.border }} />
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: theme.spacing.sm,
          }}
        >
          <AppText variant="subtitle">Tasa de cambio</AppText>
          {mode === 'MIXED' && rateSource !== 'manual' ? (
            <View
              style={{
                paddingHorizontal: theme.spacing.sm,
                paddingVertical: 4,
                borderRadius: 999,
                backgroundColor: theme.colors.successSoft,
              }}
            >
              <AppText variant="caption" color="success">
                Automática
              </AppText>
            </View>
          ) : null}
        </View>

        {mode !== 'MIXED' ? (
          <>
            <AppText variant="bodySmall" muted>
              Para cargar precios en USD y ver su equivalente en Bs con la tasa
              oficial, activa la conversión. Se actualizará sola cada 12 h.
            </AppText>
            {Number(String(rate).replace(',', '.')) > 0 ? (
              <AppText variant="caption" muted>
                Tasa guardada: 1 {rateSource === 'euro' ? 'EUR' : 'USD'} = {rate} Bs
              </AppText>
            ) : null}
            <AppText variant="label" muted>
              Activar conversión con:
            </AppText>
            <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
              <Button
                label="BCV (dólar)"
                variant="secondary"
                size="md"
                style={{ flex: 1 }}
                onPress={() => activateAutoRate('bcv')}
                loading={fetching}
              />
              <Button
                label="Euro"
                variant="secondary"
                size="md"
                style={{ flex: 1 }}
                onPress={() => activateAutoRate('euro')}
                loading={fetching}
              />
            </View>
            <AppText variant="caption" muted>
              Usa USD como moneda base y Bs como secundaria. Los precios actuales
              se tomarán como USD.
            </AppText>
            {rateError ? (
              <AppText variant="caption" color="danger">
                {rateError}
              </AppText>
            ) : null}
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', gap: theme.spacing.sm, flexWrap: 'wrap' }}>
              <Chip
                label="Manual"
                selected={rateSource === 'manual'}
                onPress={() => {
                  setRateSource('manual');
                  setRateError(null);
                  setSaved(false);
                }}
              />
              <Chip
                label="BCV (dólar)"
                selected={rateSource === 'bcv'}
                onPress={() => applyRate('bcv')}
              />
              <Chip
                label="Euro"
                selected={rateSource === 'euro'}
                onPress={() => applyRate('euro')}
              />
            </View>
            <AppText variant="caption" muted>
              {rateSource === 'manual'
                ? 'Escribes la tasa a mano.'
                : rateSource === 'bcv'
                  ? 'Se actualiza sola con la tasa oficial del dólar BCV cada 12 h.'
                  : 'Se actualiza sola con la tasa oficial del euro BCV cada 12 h.'}
            </AppText>
            <Field
              label={
                rateSource === 'euro'
                  ? 'Tasa oficial Euro (Bs por 1 EUR)'
                  : rateSource === 'bcv'
                    ? 'Tasa oficial BCV (Bs por 1 USD)'
                    : 'Tasa de cambio (Bs por 1 USD)'
              }
              value={rate}
              onChangeText={(value) => {
                setRate(value);
                setSaved(false);
              }}
              keyboardType="decimal-pad"
              placeholder="911,6243"
              hint="Se guarda en Bs por USD/EUR; si usas Bs como base, la app la invierte."
            />
            {rateSource !== 'manual' ? (
              <View style={{ gap: theme.spacing.sm }}>
                <AppText variant="caption" muted>
                  {rateUpdatedAt
                    ? `Última actualización: ${formatRateDate(rateUpdatedAt)}`
                    : 'Aún no se ha actualizado la tasa.'}
                </AppText>
                {rateFrom ? (
                  <AppText
                    variant="caption"
                    color={rateFrom === 'bcv' ? 'success' : 'warning'}
                  >
                    {rateFrom === 'bcv'
                      ? 'Tasa leída del sitio del BCV.'
                      : 'Tasa de la API de respaldo (puede ir atrasada).'}
                  </AppText>
                ) : null}
                <Button
                  label="Actualizar ahora"
                  variant="secondary"
                  size="md"
                  onPress={() => applyRate(rateSource === 'euro' ? 'euro' : 'bcv')}
                  loading={fetching}
                />
              </View>
            ) : null}
            {rateError ? (
              <AppText variant="caption" color="danger">
                {rateError}
              </AppText>
            ) : null}
          </>
        )}
      </SettingsSection>

      <SettingsSection
        icon="receipt-outline"
        title="Impuestos e inventario"
        summary={`IVA ${taxPercent || 0}%${cash ? ' · caja activa' : ''}`}
        open={openSection === 'impuestos'}
        onToggle={() => toggleSection('impuestos')}
      >
        <AppText variant="label" muted>
          Impuesto
        </AppText>
        <Field
          label="IVA (%)"
          value={taxPercent}
          onChangeText={(value) => {
            setTaxPercent(value);
            setSaved(false);
          }}
          keyboardType="decimal-pad"
          placeholder="16"
        />
        <ToggleRow
          label="El precio ya incluye IVA"
          description="Si está activo, el IVA se desglosa del precio."
          value={include}
          onValueChange={(value) => {
            setInclude(value);
            setSaved(false);
          }}
        />
        <View style={{ height: 1, backgroundColor: theme.colors.border }} />
        <AppText variant="label" muted>
          Inventario y caja
        </AppText>
        <ToggleRow
          label="Permitir stock negativo"
          description="Vender aunque no haya existencias."
          value={negative}
          onValueChange={(value) => {
            setNegative(value);
            setSaved(false);
          }}
        />
        <ToggleRow
          label="Usar caja (apertura/cierre)"
          description="Opcional. Muestra el botón de caja en Venta."
          value={cash}
          onValueChange={(value) => {
            setCash(value);
            setSaved(false);
          }}
        />
      </SettingsSection>

      <SettingsSection
        icon="shield-checkmark-outline"
        title="Seguridad"
        summary={pinActive ? 'PIN activo' : 'Sin PIN'}
        open={openSection === 'seguridad'}
        onToggle={() => toggleSection('seguridad')}
      >
        {pinActive ? (
          <>
            <AppText variant="caption" muted>
              El PIN se pide al abrir la app en frío. Pasar a segundo plano no
              bloquea la caja.
            </AppText>
            <AppText variant="caption" muted>
              PIN protegido con Argon2id. Tras 5 intentos fallidos, espera 30 s.
            </AppText>
            {biometricAvailable ? (
              <ToggleRow
                label="Usar huella"
                description={
                  biometricEnabled
                    ? 'Desbloqueo con huella activado.'
                    : 'Desbloquea con la huella del teléfono.'
                }
                value={biometricEnabled}
                onValueChange={(value) => void toggleBiometric(value)}
              />
            ) : (
              <AppText variant="caption" muted>
                Este teléfono no tiene huella configurada.
              </AppText>
            )}
            {bioSaving ? (
              <AppText variant="caption" muted>
                Guardando preferencia…
              </AppText>
            ) : null}
            <Button
              label="Cambiar PIN"
              variant="secondary"
              size="md"
              icon="keypad-outline"
              onPress={() => router.push('/pin')}
              fullWidth
            />
            <Button
              label="Desactivar PIN y huella"
              variant="danger"
              size="md"
              icon="lock-open-outline"
              onPress={confirmDisablePin}
              disabled={bioSaving}
              fullWidth
            />
            <Button
              label="Bloquear ahora"
              variant="ghost"
              size="md"
              icon="lock-closed-outline"
              onPress={lock}
              fullWidth
            />
          </>
        ) : (
          <>
            <AppText variant="caption" muted>
              Sin PIN: la app abre directamente. Actívalo si quieres proteger la
              caja al abrir el teléfono.
            </AppText>
            <Button
              label="Activar PIN"
              variant="secondary"
              size="md"
              icon="keypad-outline"
              onPress={() => router.push('/pin')}
              fullWidth
            />
          </>
        )}
        {securityError ? (
          <AppText variant="caption" color="danger">
            {securityError}
          </AppText>
        ) : null}
      </SettingsSection>

      <SettingsSection
        icon="cloud-outline"
        title="Datos y copia de seguridad"
        summary={dataSummary}
        open={openSection === 'datos'}
        onToggle={() => toggleSection('datos')}
      >
        <AppText variant="caption" muted>
          Guarda una copia de la base en Archivos/Drive o restaura una existente.
          La restauración reemplaza todos los datos actuales.
        </AppText>
        <AppText variant="caption" color={dbEncrypted ? 'success' : 'warning'}>
          {dbEncrypted
            ? 'Base de datos cifrada con SQLCipher.'
            : 'Base de datos sin cifrar en este dispositivo.'}
        </AppText>
        <Button
          label="Crear copia de seguridad"
          variant="secondary"
          size="md"
          icon="cloud-download-outline"
          onPress={() => void backup()}
          loading={backingUp}
          disabled={restoring}
          fullWidth
        />
        <Button
          label="Restaurar copia"
          variant="secondary"
          size="md"
          icon="cloud-upload-outline"
          onPress={confirmRestore}
          loading={restoring}
          disabled={backingUp}
          fullWidth
        />
        <View style={{ height: 1, backgroundColor: theme.colors.border }} />
        <AppText variant="label">Copia portable</AppText>
        <AppText variant="caption" muted>
          Se cifra con una contraseña tuya y se puede restaurar en cualquier
          teléfono, aunque cambies de equipo. Guárdala fuera del teléfono.
        </AppText>
        {portableMode === null ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Button
              label="Crear copia portable"
              variant="secondary"
              size="md"
              icon="lock-closed-outline"
              onPress={() => startPortable('create')}
              disabled={portableBusy}
              fullWidth
            />
            <Button
              label="Restaurar copia portable"
              variant="secondary"
              size="md"
              icon="lock-open-outline"
              onPress={() => startPortable('restore')}
              disabled={portableBusy}
              fullWidth
            />
          </View>
        ) : (
          <View style={{ gap: theme.spacing.sm }}>
            <Field
              label="Contraseña"
              value={portablePassword}
              onChangeText={setPortablePassword}
              secureTextEntry
              placeholder="Mínimo 8 caracteres"
            />
            {portableMode === 'create' ? (
              <Field
                label="Repite la contraseña"
                value={portableConfirm}
                onChangeText={setPortableConfirm}
                secureTextEntry
                placeholder="Otra vez"
              />
            ) : null}
            {portableError ? (
              <AppText variant="caption" color="danger">
                {portableError}
              </AppText>
            ) : null}
            <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
              <Button
                label="Cancelar"
                variant="ghost"
                size="md"
                style={{ flex: 1 }}
                onPress={() => startPortableCancel()}
                disabled={portableBusy}
              />
              <Button
                label={portableMode === 'create' ? 'Crear' : 'Restaurar'}
                size="md"
                style={{ flex: 1 }}
                onPress={() => void runPortable()}
                loading={portableBusy}
              />
            </View>
          </View>
        )}
        <View style={{ height: 1, backgroundColor: theme.colors.border }} />
        <ToggleRow
          label="Copia automática diaria"
          description="Se guarda al abrir la app; conserva 7 copias locales."
          value={autoBackup?.enabled ?? false}
          onValueChange={(value) => void toggleAutoBackup(value)}
        />
        {autoBackup?.lastAt ? (
          <AppText variant="caption" muted>
            Última copia automática: {formatRateDate(autoBackup.lastAt)}
          </AppText>
        ) : null}
        {autoBackup?.enabled ? (
          <Button
            label="Compartir última copia automática"
            variant="secondary"
            size="md"
            icon="share-outline"
            onPress={() => void shareAuto()}
            disabled={autoSaving || !autoBackup?.lastAt}
            fullWidth
          />
        ) : null}
        {autoSaving ? (
          <AppText variant="caption" muted>
            Guardando copia…
          </AppText>
        ) : null}
        {dataStatus ? (
          <AppText variant="caption" color="success">
            {dataStatus}
          </AppText>
        ) : null}
        {dataError ? (
          <AppText variant="caption" color="danger">
            {dataError}
          </AppText>
        ) : null}
      </SettingsSection>

      <SettingsSection
        icon="print-outline"
        title="Impresora"
        summary={printer ? printer.name : 'Sin configurar'}
        open={openSection === 'impresora'}
        onToggle={() => toggleSection('impresora')}
      >
        <AppText variant="caption" muted>
          Para imprimir el ticket en una térmica Bluetooth (ESC/POS). Empareja la
          impresora primero en los ajustes de Bluetooth del teléfono.
        </AppText>
        {!isPrinterAvailable() ? (
          <AppText variant="caption" color="warning">
            La impresión solo está disponible en el teléfono.
          </AppText>
        ) : (
          <>
            {printer ? (
              <View style={{ gap: theme.spacing.sm }}>
                <AppText variant="bodySmall">
                  {printer.name} · {printer.address}
                </AppText>
                <Button
                  label="Imprimir prueba"
                  variant="secondary"
                  size="md"
                  icon="print-outline"
                  onPress={() => void testPrinter()}
                  loading={printerBusy}
                  fullWidth
                />
                <Button
                  label="Olvidar impresora"
                  variant="ghost"
                  size="md"
                  onPress={() => void forgetPrinter()}
                  disabled={printerBusy}
                  fullWidth
                />
              </View>
            ) : (
              <Button
                label="Buscar impresoras vinculadas"
                variant="secondary"
                size="md"
                icon="bluetooth-outline"
                onPress={() => void loadPrinters()}
                loading={printerBusy}
                fullWidth
              />
            )}
            {printerList.map((device) => (
              <Pressable
                key={device.address}
                onPress={() => void choosePrinter(device)}
                style={({ pressed }) => ({
                  paddingVertical: theme.spacing.sm,
                  paddingHorizontal: theme.spacing.md,
                  borderRadius: theme.radius.sm,
                  backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                })}
              >
                <AppText variant="bodySmall">{device.name}</AppText>
                <AppText variant="caption" muted>
                  {device.address}
                </AppText>
              </Pressable>
            ))}
            {printerStatus ? (
              <AppText variant="caption" color="success">
                {printerStatus}
              </AppText>
            ) : null}
            {printerError ? (
              <AppText variant="caption" color="danger">
                {printerError}
              </AppText>
            ) : null}
          </>
        )}
      </SettingsSection>

      <SettingsSection
        icon="pulse-outline"
        title="Registro de actividad"
        summary={
          audit.length > 0
            ? `${audit.length} ${audit.length === 1 ? 'movimiento reciente' : 'movimientos recientes'}`
            : 'Sin cambios registrados'
        }
        open={openSection === 'actividad'}
        onToggle={() => toggleSection('actividad')}
      >
        <AppText variant="caption" muted>
          Cambios de precio, ajustes de stock y modificaciones de configuración.
          Así sabes qué pasó y cuándo, aunque el teléfono lo use otra persona.
        </AppText>
        {audit.length === 0 ? (
          <AppText variant="caption" muted>
            Todavía no hay cambios registrados.
          </AppText>
        ) : (
          audit.map((entry) => (
            <View
              key={entry.id}
              style={{
                paddingVertical: theme.spacing.sm,
                borderBottomWidth: 1,
                borderBottomColor: theme.colors.border,
                gap: 2,
              }}
            >
              <AppText variant="bodySmall">{entry.action}</AppText>
              <AppText variant="caption" muted>
                {formatRateDate(entry.createdAt)}
                {entry.detail ? ` · ${entry.detail}` : ''}
              </AppText>
            </View>
          ))
        )}
      </SettingsSection>

      <SettingsSection
        icon="pricetags-outline"
        title="Categorías"
        summary={
          categories.length === 0
            ? 'Sin categorías'
            : `${categories.length} ${categories.length === 1 ? 'categoría' : 'categorías'}`
        }
        open={openSection === 'categorias'}
        onToggle={() => toggleSection('categorias')}
      >
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field
              label="Nueva categoría"
              value={newCategory}
              onChangeText={setNewCategory}
              placeholder="Ej. Bebidas"
            />
          </View>
          <Button label="Añadir" size="md" onPress={addCategory} />
        </View>
        <View style={{ gap: theme.spacing.sm }}>
          {categories.length === 0 ? (
            <AppText variant="caption" muted>
              Aún no hay categorías.
            </AppText>
          ) : (
            categories.map((category) => (
              <View
                key={category.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: theme.spacing.md,
                  minHeight: 40,
                }}
              >
                <AppText variant="bodySmall">{category.name}</AppText>
                <Button
                  label="Borrar"
                  variant="ghost"
                  size="md"
                  onPress={() => removeCategory(category.id, category.name)}
                />
              </View>
            ))
          )}
        </View>
      </SettingsSection>

      {error ? (
        <Card
          style={{
            backgroundColor: theme.colors.dangerSoft,
            borderColor: theme.colors.dangerSoft,
          }}
        >
          <AppText variant="caption" color="danger">
            {error}
          </AppText>
        </Card>
      ) : null}

      {saved ? (
        <Card
          style={{
            backgroundColor: theme.colors.successSoft,
            borderColor: theme.colors.successSoft,
          }}
        >
          <AppText variant="caption" color="success">
            {savedLabel}
          </AppText>
        </Card>
      ) : null}

      <Button label="Guardar ajustes" onPress={save} loading={saving} fullWidth />

      <AppText variant="caption" muted center>
        Zafiro POS · v0.9.7 · datos locales en el teléfono
      </AppText>
    </Screen>
  );
}
