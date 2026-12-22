import React, { useRef } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { LandingScreen } from '../screens/auth/LandingScreen';
import { LoginScreen } from '../screens/auth/LoginScreen';
import { WorkspaceLoginScreen } from '../screens/auth/WorkspaceLoginScreen';
import { DeviceRegistrationScreen } from '../screens/auth/DeviceRegistrationScreen';
import { PendingApprovalScreen } from '../screens/auth/PendingApprovalScreen';
import { RegisterOrgScreen } from '../screens/auth/RegisterOrgScreen';
import { AuthStackParamList } from './types';
import { useAuthStore } from '../store/authStore';

const Stack = createNativeStackNavigator<AuthStackParamList>();

export const AuthNavigator: React.FC = () => {
  // Capture initial route only on AuthNavigator mount so updating `tenantSlug` inside LoginScreen
  // does not tear down and remount the navigator mid-navigation.
  const initialRouteRef = useRef<keyof AuthStackParamList | null>(null);
  if (!initialRouteRef.current) {
    const { didSignOut, tenantSlug } = useAuthStore.getState();
    initialRouteRef.current = tenantSlug
      ? 'WorkspaceLogin'
      : didSignOut
        ? 'Login'
        : 'Landing';
  }

  return (
    <Stack.Navigator
      initialRouteName={initialRouteRef.current}
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="Landing" component={LandingScreen} />
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="WorkspaceLogin" component={WorkspaceLoginScreen} />
      <Stack.Screen name="DeviceRegistration" component={DeviceRegistrationScreen} />
      <Stack.Screen name="PendingApproval" component={PendingApprovalScreen} />
      <Stack.Screen name="RegisterOrg" component={RegisterOrgScreen} />
    </Stack.Navigator>
  );
};
