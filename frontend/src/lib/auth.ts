import type { User } from './types';
import { useApp } from '../store/useApp';
import { sendResetEmailViaEmailJS } from './emailjs';

const API = '/api/v1';
let accessToken: string | null = null;

export function getAccessToken() {
  return accessToken;
}

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export interface AuthResult {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: User;
}

export interface ResetPasswordRequestResult {
  message: string;
  reset_link?: string | null;
}

export interface ResetPasswordConfirmResult {
  message: string;
}

async function parseError(response: Response): Promise<string> {
  try {
    const body = await response.json();
    return body?.error?.message ?? body?.detail ?? 'Request failed.';
  } catch {
    return `Request failed (${response.status}).`;
  }
}

export async function registerAccount(input: {
  email: string;
  password: string;
  display_name: string;
}): Promise<AuthResult> {
  const response = await fetch(`${API}/auth/register`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  if (!response.ok) throw new Error(await parseError(response));

  const result = (await response.json()) as AuthResult;

  useApp.getState().clearConversations();
  setAccessToken(result.access_token);

  return result;
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<AuthResult> {
  const response = await fetch(`${API}/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  if (!response.ok) throw new Error(await parseError(response));

  const result = (await response.json()) as AuthResult;

  useApp.getState().clearConversations();
  setAccessToken(result.access_token);

  return result;
}

export async function refreshSession(): Promise<AuthResult> {
  const response = await fetch(`${API}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
  });

  if (!response.ok) throw new Error(await parseError(response));

  const result = (await response.json()) as AuthResult;
  setAccessToken(result.access_token);

  return result;
}

export async function logoutAccount(): Promise<void> {
  try {
    await fetch(`${API}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    });
  } finally {
    setAccessToken(null);
    useApp.getState().clearConversations();
  }
}

export async function requestPasswordReset(email: string): Promise<ResetPasswordRequestResult> {
  const normalizedEmail = email.trim().toLowerCase();

  const response = await fetch(`${API}/auth/reset-password-request`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: normalizedEmail }),
  });

  if (!response.ok) throw new Error(await parseError(response));

  const result = (await response.json()) as ResetPasswordRequestResult;

  if (result.reset_link) {
    await sendResetEmailViaEmailJS(normalizedEmail, result.reset_link);
  }

  return result;
}

export async function confirmPasswordReset(input: {
  token: string;
  new_password: string;
}): Promise<ResetPasswordConfirmResult> {
  const response = await fetch(`${API}/auth/reset-password-confirm`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: input.token.trim(),
      new_password: input.new_password,
    }),
  });

  if (!response.ok) throw new Error(await parseError(response));

  return (await response.json()) as ResetPasswordConfirmResult;
}