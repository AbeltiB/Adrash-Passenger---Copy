// src/features/auth/hooks/useOtpVerify.ts
import { useMutation } from '@tanstack/react-query';
import { apiClient } from '../../../api/client';
import { ENDPOINTS } from '../../../api/endpoints';
import { storeDevicePhone, storeDeviceToken, storeTokens } from '../utils/token';
import { normalizeTokenPair } from '../utils/tokenPair';
import { useAuthStore } from '../store/authStore';
import type { ApiResponse } from '../../../types';
import type { TokenPair } from '../../../api/types';

// ─── Request / Response shapes ────────────────────────────────────────────────

interface OtpVerifyPayload {
  phone: string;
  code: string;
  existingDeviceToken?: string | null;
  deviceLabel?: string;
  deviceFingerprint?: string;
}

interface OtpVerifyResult {
  tokens: TokenPair;
  deviceToken?: string;
  isNewUser: boolean;
  needsSetup: boolean;
  agreementRequired: boolean;
}

type MaybeWrapped = OtpVerifyResult | ApiResponse<OtpVerifyResult>;

function isWrapped(v: MaybeWrapped): v is ApiResponse<OtpVerifyResult> {
  return typeof v === 'object' && v !== null && 'success' in v && 'data' in v;
}

function unwrap(v: MaybeWrapped): OtpVerifyResult {
  return isWrapped(v) ? v.data : v;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useOtpVerify() {
  const setAuthenticated = useAuthStore((s) => s.setAuthenticated);

  return useMutation<OtpVerifyResult, unknown, OtpVerifyPayload>({
    mutationFn: async (data) => {
      const res = await apiClient.post<MaybeWrapped>(ENDPOINTS.AUTH.VERIFY_OTP, data);
      return unwrap(res.data);
    },
    onSuccess: async (result, payload) => {
      const tokens = normalizeTokenPair(result.tokens);
      if (!tokens) throw new Error('Sign-in response had no session');
      await storeTokens(tokens);
      if (result.deviceToken) await storeDeviceToken(result.deviceToken);
      await storeDevicePhone(payload.phone);
      setAuthenticated(true);
    },
  });
}