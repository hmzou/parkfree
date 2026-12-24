import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../../src/components/ui';
import { useLocale } from '../../src/contexts/LocaleContext';
import { t } from '../../src/i18n';

const TABS = [
  { name: 'index', label: 'tabs.map', icon: 'map' },
  { name: 'history', label: 'tabs.history', icon: 'time-outline' },
  { name: 'profile', label: 'tabs.profile', icon: 'person-circle-outline' },
] as const;

/** The default 49 cuts off the labels */
const BAR_HEIGHT = 56;

export default function TabsLayout() {
  useLocale();
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // A height set here has to include the phone's own bottom bar
        tabBarStyle: { backgroundColor: '#111', borderTopColor: '#222', height: BAR_HEIGHT + bottom },
        tabBarActiveTintColor: COLORS.accent,
        tabBarInactiveTintColor: COLORS.textDim,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      {TABS.map(({ name, label, icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: t(label),
            tabBarIcon: ({ color, size }) => <Ionicons name={icon} size={size} color={color} />,
          }}
        />
      ))}
    </Tabs>
  );
}
