// src/features/auth/hooks/usePinVerify.ts
import { useMutation } from '@tanstack/react-query';
import { apiClient } from '../../../api/client';
import { ENDPOINTS } from '../../../api/endpoints';
import type { ApiResponse, AuthTokens } from '../../../types';
import type { UserDto } from '../../../api/types';
import { forgetPassengerData } from '../../../lib/savedData';
import { useAuthStore } from '../store/authStore';
import {
  storeDevicePhone,
  storeDeviceToken,
  storeTokens,
} from '../utils/token';
import { normalizeTokenPair } from '../utils/tokenPair';

interface PinVerifyPayload {
  phone: string;
  pin: string;
  deviceToken: string;
}

interface PinVerifyResult {
  tokens: AuthTokens;
  user?: UserDto | null;
  deviceToken?: string | null;
  agreementRequired: boolean;
  agreementVersion?: string | null;
}

type RawPinVerifyResult = Omit<PinVerifyResult, 'tokens'> & {
  tokens: unknown;
};

type MaybeWrapped = RawPinVerifyResult | ApiResponse<RawPinVerifyResult>;

function isWrapped(value: MaybeWrapped): value is ApiResponse<RawPinVerifyResult> {
  return typeof value === 'object' && value !== null && 'success' in value && 'data' in value;
}

function unwrap(value: MaybeWrapped): RawPinVerifyResult {
  return isWrapped(value) ? value.data : value;
}

function userDtoToAuthUser(user: UserDto, phoneFallback: string) {
  const [firstName = '', ...rest] = (user.fullName ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    id: user.id,
    firstName,
    lastName: rest.join(' '),
    phoneNumber: user.phone ?? phoneFallback,
    createdAt: new Date().toISOString(),
  };
}

export function usePinVerify() {
  const setAuthenticated = useAuthStore((s) => s.setAuthenticated);
  const setUser = useAuthStore((s) => s.setUser);

  return useMutation<PinVerifyResult, unknown, PinVerifyPayload>({
    mutationFn: async (payload) => {
      const res = await apiClient.post<MaybeWrapped>(ENDPOINTS.AUTH.VERIFY_PIN, payload);
      const data = unwrap(res.data);
      const tokens = normalizeTokenPair(data.tokens);
      if (!tokens) throw new Error('Sign-in response had no session');
      return { ...data, tokens };
    },
    onSuccess: async (result, payload) => {
      forgetPassengerData(); // it may be someone else's than the last session's
      await storeTokens(result.tokens);
      await storeDevicePhone(payload.phone);
      if (result.deviceToken) await storeDeviceToken(result.deviceToken);
      if (result.user) setUser(userDtoToAuthUser(result.user, payload.phone));
      setAuthenticated(true);
    },
  });
}
