import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  BarChart3,
  Headphones,
  Home as HomeIcon,
  Settings as SettingsIcon,
} from '../components/icons';
import { useAuth } from '../auth/AuthProvider';
import { Loading } from '../components/ui';
import { useTheme } from '../theme';
import Welcome from '../screens/auth/Welcome';
import Login from '../screens/auth/Login';
import Signup from '../screens/auth/Signup';
import TwoFactor from '../screens/auth/TwoFactor';
import ForgotPassword from '../screens/auth/ForgotPassword';
import Verify from '../screens/auth/Verify';
import Home from '../screens/app/Home';
import Settings from '../screens/app/Settings';
import Pending from '../screens/app/Pending';
import PinSetup from '../screens/app/PinSetup';
import Services from '../screens/buy/Services';
import Buy from '../screens/buy/Buy';
import Transaction from '../screens/buy/Transaction';
import ComingSoon from '../screens/buy/ComingSoon';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const pending = (title, webPath) => ({ component: Pending, initialParams: { title, webPath } });

function Tabs() {
  const { colors } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surface1,
          borderTopColor: colors.border,
          height: 64,
          paddingTop: 6,
        },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
      }}
    >
      <Tab.Screen
        name="Home"
        component={Home}
        options={{ tabBarIcon: ({ color }) => <HomeIcon color={color} size={24} /> }}
      />
      <Tab.Screen
        name="Transactions"
        {...pending('Transactions', '/app/transactions')}
        options={{
          tabBarIcon: ({ color }) => <BarChart3 color={color} size={24} />,
          headerShown: true,
        }}
      />
      <Tab.Screen
        name="Support"
        {...pending('Support', '/app/support')}
        options={{
          tabBarIcon: ({ color }) => <Headphones color={color} size={24} />,
          headerShown: true,
        }}
      />
      <Tab.Screen
        name="Settings"
        component={Settings}
        options={{ tabBarIcon: ({ color }) => <SettingsIcon color={color} size={24} /> }}
      />
    </Tab.Navigator>
  );
}

export default function Navigation() {
  const { colors } = useTheme();
  const { status, user } = useAuth();
  const base = colors.scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.primary,
      background: colors.bg,
      card: colors.surface1,
      text: colors.text,
      border: colors.border,
    },
  };
  if (status === 'loading') return <Loading />;
  const header = {
    headerStyle: { backgroundColor: colors.bg },
    headerTintColor: colors.text,
    headerShadowVisible: false,
    headerTitle: '',
  };
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={header}>
        {status !== 'signedIn' ? (
          <>
            <Stack.Screen name="Welcome" component={Welcome} options={{ headerShown: false }} />
            <Stack.Screen name="Login" component={Login} />
            <Stack.Screen name="Signup" component={Signup} />
            <Stack.Screen name="TwoFactor" component={TwoFactor} />
            <Stack.Screen name="ForgotPassword" component={ForgotPassword} />
          </>
        ) : user?.needsVerification ? (
          <Stack.Screen name="Verify" component={Verify} options={{ headerShown: false }} />
        ) : (
          <>
            <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
            <Stack.Screen name="Buy" component={Buy} />
            <Stack.Screen name="Services" component={Services} />
            <Stack.Screen name="ComingSoon" component={ComingSoon} />
            <Stack.Screen name="PinSetup" component={PinSetup} />
            <Stack.Screen name="Wallet" {...pending('Fund wallet', '/app/wallet')} />
            <Stack.Screen
              name="Notifications"
              {...pending('Notifications', '/app/notifications')}
            />
            <Stack.Screen name="Transaction" component={Transaction} />
            <Stack.Screen name="Pending" component={Pending} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
