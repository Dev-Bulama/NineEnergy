import { View } from 'react-native';
import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigationRef } from './ref';
import { listenForLinks, setLinkTarget } from '../lib/openLink';
import { createChannels, registerToken, startPush } from '../push';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  BarChart3,
  Headphones,
  Home as HomeIcon,
  Settings as SettingsIcon,
} from '../components/icons';
import { useAuth } from '../auth/AuthProvider';
import { Startup } from '../components/ui';
import { useTheme } from '../theme';
import Welcome from '../screens/auth/Welcome';
import Login from '../screens/auth/Login';
import Signup from '../screens/auth/Signup';
import TwoFactor from '../screens/auth/TwoFactor';
import ForgotPassword from '../screens/auth/ForgotPassword';
import WelcomeBack from '../screens/auth/WelcomeBack';
import Verify from '../screens/auth/Verify';
import Home from '../screens/app/Home';
import Settings from '../screens/app/Settings';
import Pending from '../screens/app/Pending';
import PinSetup from '../screens/app/PinSetup';
import Services from '../screens/buy/Services';
import Buy from '../screens/buy/Buy';
import Transaction from '../screens/buy/Transaction';
import ComingSoon from '../screens/buy/ComingSoon';
import Unlock from '../screens/auth/Unlock';
import Transactions from '../screens/app/Transactions';
import Notifications from '../screens/app/Notifications';
import WebPage from '../screens/app/WebPage';
import Wallet from '../screens/wallet/Wallet';
import FundingResult from '../screens/wallet/FundingResult';
import Support from '../screens/support/Support';
import NewTicket from '../screens/support/NewTicket';
import Ticket from '../screens/support/Ticket';
import Profile from '../screens/settings/Profile';
import Security from '../screens/settings/Security';
import Beneficiaries from '../screens/settings/Beneficiaries';
import Scheduled from '../screens/settings/Scheduled';
import Referrals from '../screens/settings/Referrals';
import Marketer from '../screens/settings/Marketer';
import GiftShop from '../screens/settings/GiftShop';
import Withdraw from '../screens/wallet/Withdraw';
import GoldStars from '../screens/settings/Stars';
import WhatsNew from '../screens/app/WhatsNew';

const Stack = createNativeStackNavigator();
export { navigationRef };
const Tab = createBottomTabNavigator();

function Tabs() {
  const { colors } = useTheme();
  // A fixed height stops the tab bar adding room for the system navigation bar itself, so
  // add it here: otherwise the gesture bar or the three buttons sit on top of the labels.
  const bottom = useSafeAreaInsets().bottom;
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surface1,
          borderTopColor: colors.border,
          height: 64 + bottom,
          paddingTop: 6,
          paddingBottom: bottom,
        },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
      }}
    >
      <Tab.Screen
        name="Home"
        component={Home}
        options={{
          tabBarIcon: ({ color }) => <HomeIcon color={color} size={24} />,
          tabBarButtonTestID: 'tab-home',
        }}
      />
      <Tab.Screen
        name="Transactions"
        component={Transactions}
        options={{
          tabBarIcon: ({ color }) => <BarChart3 color={color} size={24} />,
          tabBarButtonTestID: 'tab-transactions',
        }}
      />
      <Tab.Screen
        name="Support"
        component={Support}
        options={{
          tabBarIcon: ({ color }) => <Headphones color={color} size={24} />,
          tabBarButtonTestID: 'tab-support',
        }}
      />
      <Tab.Screen
        name="Settings"
        component={Settings}
        options={{
          tabBarIcon: ({ color }) => <SettingsIcon color={color} size={24} />,
          tabBarButtonTestID: 'tab-settings',
        }}
      />
    </Tab.Navigator>
  );
}

export default function Navigation() {
  const { colors } = useTheme();
  const { status, user, locked } = useAuth();
  const inApp = status === 'signedIn' && !user?.needsVerification;
  useEffect(() => listenForLinks(), []);
  useEffect(() => {
    if (!inApp) return setLinkTarget(false);
    createChannels();
    registerToken();
    const stop = startPush();
    // Let the screens mount before opening a link that waited for sign-in.
    const t = setTimeout(() => setLinkTarget(true), 0);
    return () => {
      clearTimeout(t);
      stop();
      setLinkTarget(false);
    };
  }, [inApp]);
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
  if (status === 'loading') return <Startup />;
  const header = {
    headerStyle: { backgroundColor: colors.bg },
    headerTintColor: colors.text,
    headerShadowVisible: false,
    headerTitle: '',
  };
  return (
    <View style={{ flex: 1 }}>
      <NavigationContainer ref={navigationRef} theme={theme}>
        <Stack.Navigator screenOptions={header}>
          {status !== 'signedIn' ? (
            <>
              <Stack.Screen name="Welcome" component={Welcome} options={{ headerShown: false }} />
              <Stack.Screen name="Login" component={Login} />
              <Stack.Screen name="Signup" component={Signup} />
              <Stack.Screen name="TwoFactor" component={TwoFactor} />
              <Stack.Screen name="ForgotPassword" component={ForgotPassword} />
              <Stack.Screen name="WelcomeBack" component={WelcomeBack} />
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
              <Stack.Screen name="Wallet" component={Wallet} />
              <Stack.Screen
                name="FundingResult"
                component={FundingResult}
                options={{ headerBackVisible: false, gestureEnabled: false }}
              />
              <Stack.Screen name="Notifications" component={Notifications} />
              <Stack.Screen
                name="WebPage"
                component={WebPage}
                options={({ route }) => ({ headerTitle: route.params?.title || '' })}
              />
              <Stack.Screen name="NewTicket" component={NewTicket} />
              <Stack.Screen name="Ticket" component={Ticket} />
              <Stack.Screen name="Profile" component={Profile} />
              <Stack.Screen name="Security" component={Security} />
              <Stack.Screen name="Beneficiaries" component={Beneficiaries} />
              <Stack.Screen name="Scheduled" component={Scheduled} />
              <Stack.Screen name="Referrals" component={Referrals} />
              <Stack.Screen name="Marketer" component={Marketer} />
              <Stack.Screen name="GiftShop" component={GiftShop} options={{ title: 'Gift shop' }} />
              <Stack.Screen name="Withdraw" component={Withdraw} />
              <Stack.Screen
                name="GoldStars"
                component={GoldStars}
                options={{ title: 'Gold Stars' }}
              />
              <Stack.Screen
                name="WhatsNew"
                component={WhatsNew}
                options={{ title: 'What’s new' }}
              />
              <Stack.Screen name="Transaction" component={Transaction} />
              <Stack.Screen name="Pending" component={Pending} />
            </>
          )}
        </Stack.Navigator>
      </NavigationContainer>
      {/* Over the app, not instead of it: unlocking returns to the same screen. */}
      {status === 'signedIn' && locked && <Unlock />}
    </View>
  );
}
