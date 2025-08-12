import Constants from 'expo-constants';
export const API_URL = (Constants?.expoConfig?.extra as any)?.apiUrl || process.env.API_URL || 'http://localhost:4000';
