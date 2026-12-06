import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Modal, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { formatMoney, money } from '@/domain/money';
import { useReceivables } from '@/features/reports/use-reports';
import { useBusiness } from '@/features/settings/use-business';
import { useTheme } from '@/theme';

interface QuickActionsProps {
  visible: boolean;
  onClose: () => void;
}

export function QuickActions({ visible, onClose }: QuickActionsProps) {
  const theme = useTheme();
  const router = useRouter();
  const { business } = useBusiness();
  const { items } = useReceivables();

  const currency = business?.baseCurrency ?? 'USD';
  const owed = items.reduce((sum, item) => sum + item.balanceCents, 0);
  const debtLabel =
    items.length === 0
      ? 'Sin deudas'
      : `${items.length} ${items.length === 1 ? 'cuenta' : 'cuentas'} · ${formatMoney(
          money(owed, currency),
        )}`;

  const go = (path: '/ventas' | '/por-cobrar' | '/caja' | '/gastos') => {
    onClose();
    router.push(path);
  };

  const actions: {
    key: string;
    icon: keyof typeof Ionicons.glyphMap;
    title: string;
    subtitle: string;
    onPress: () => void;
  }[] = [
    {
      key: 'historial',
      icon: 'receipt-outline',
      title: 'Historial',
      subtitle: 'Ventas y tickets',
      onPress: () => go('/ventas'),
    },
    {
      key: 'cobrar',
      icon: 'people-outline',
      title: 'Por cobrar',
      subtitle: debtLabel,
      onPress: () => go('/por-cobrar'),
    },
    {
      key: 'caja',
      icon: 'wallet-outline',
      title: 'Caja',
      subtitle: business?.cashEnabled ? 'Apertura y cierre' : 'Actívala en Ajustes',
      onPress: () => go('/caja'),
    },
    {
      key: 'gastos',
      icon: 'trending-down-outline',
      title: 'Gastos',
      subtitle: 'Registrar un gasto',
      onPress: () => go('/gastos'),
    },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(15,23,42,0.45)',
          justifyContent: 'flex-end',
        }}
      >
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <SafeAreaView
          edges={['bottom']}
          style={{
            backgroundColor: theme.colors.surface,
            borderTopLeftRadius: theme.radius.lg,
            borderTopRightRadius: theme.radius.lg,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: theme.spacing.lg,
              borderBottomWidth: 1,
              borderBottomColor: theme.colors.border,
            }}
          >
            <AppText variant="subtitle">Accesos rápidos</AppText>
            <Button label="Cerrar" variant="ghost" size="md" onPress={onClose} />
          </View>

          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: theme.spacing.md,
              padding: theme.spacing.lg,
            }}
          >
            {actions.map((action) => (
              <Pressable
                key={action.key}
                accessibilityRole="button"
                accessibilityLabel={`${action.title}. ${action.subtitle}`}
                onPress={action.onPress}
                style={({ pressed }) => ({
                  flexGrow: 1,
                  flexBasis: '45%',
                  minHeight: 104,
                  gap: theme.spacing.sm,
                  padding: theme.spacing.lg,
                  borderRadius: theme.radius.md,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: pressed ? theme.colors.surface3 : theme.colors.surface2,
                })}
              >
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: theme.colors.accentSoft,
                  }}
                >
                  <Ionicons name={action.icon} size={18} color={theme.colors.accent} />
                </View>
                <View style={{ gap: 2 }}>
                  <AppText variant="label">{action.title}</AppText>
                  <AppText variant="caption" muted numberOfLines={2}>
                    {action.subtitle}
                  </AppText>
                </View>
              </Pressable>
            ))}
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
