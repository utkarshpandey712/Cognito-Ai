const EMAILJS_SEND_URL = 'https://api.emailjs.com/api/v1.0/email/send';
const DEFAULT_TIMEOUT_MS = 15000;
const PRODUCTION_ORIGIN = 'https://cognitoai.com';

export interface ResetEmailPayload {
  email: string;
  link?: string;
  token?: string;
  companyName?: string;
}

function getFallbackOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  const envUrl = import.meta.env.VITE_FRONTEND_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, '');
  }
  return PRODUCTION_ORIGIN;
}

function extractToken(link: string): string {
  const trimmed = link.trim();
  if (!trimmed) return '';

  try {
    const url = new URL(trimmed, getFallbackOrigin());
    return (
      url.searchParams.get('token') ??
      url.searchParams.get('reset_token') ??
      url.searchParams.get('code') ??
      ''
    ).trim();
  } catch {
    const match = trimmed.match(/[?&](?:token|reset_token|code)=([^&]+)/i);
    return match ? decodeURIComponent(match[1]).trim() : '';
  }
}

function buildResetLink(rawLink: string, token: string): string {
  const origin = getFallbackOrigin();
  const trimmed = rawLink.trim();

  if (trimmed) {
    try {
      const url = new URL(trimmed, origin);
      if (token && !url.searchParams.get('token') && !url.searchParams.get('reset_token')) {
        url.searchParams.set('token', token);
      }
      return url.toString();
    } catch {
      return trimmed;
    }
  }

  if (!token) {
    return `${origin}/?mode=reset`;
  }

  return `${origin}/?token=${encodeURIComponent(token)}`;
}

function parseErrorBody(rawBody: string): string {
  const trimmed = rawBody.trim();
  if (!trimmed) return '';

  try {
    const parsed = JSON.parse(trimmed) as {
      message?: string;
      error?: string;
      detail?: string;
    };
    return (parsed.message || parsed.error || parsed.detail || trimmed).trim();
  } catch {
    return trimmed;
  }
}

export async function sendResetEmailViaEmailJS(
  emailOrPayload: string | ResetEmailPayload,
  linkArg = ''
): Promise<void> {
  const payload: ResetEmailPayload =
    typeof emailOrPayload === 'string'
      ? { email: emailOrPayload, link: linkArg }
      : emailOrPayload;

  const serviceId = import.meta.env.VITE_EMAILJS_SERVICE_ID?.trim();
  const templateId = import.meta.env.VITE_EMAILJS_TEMPLATE_ID?.trim();
  const publicKey = import.meta.env.VITE_EMAILJS_PUBLIC_KEY?.trim();

  if (!serviceId || !templateId || !publicKey) {
    throw new Error('Missing EmailJS environment variables');
  }

  const cleanEmail = (payload.email ?? '').trim();
  if (!cleanEmail) {
    throw new Error('Recipient email is required');
  }

  const extractedToken = extractToken(payload.link ?? '');
  const token = (payload.token ?? extractedToken).trim();
  const resetLink = buildResetLink(payload.link ?? '', token);
  const companyName = (payload.companyName ?? 'Cognito AI').trim() || 'Cognito AI';

  const templateParams = {
    email: cleanEmail,
    to_email: cleanEmail,
    user_email: cleanEmail,
    recipient: cleanEmail,
    reply_to: cleanEmail,
    to_name: cleanEmail.split('@')[0] || 'User',
    link: resetLink,
    reset_link: resetLink,
    reset_url: resetLink,
    action_url: resetLink,
    token,
    reset_token: token,
    company_name: companyName,
    brand_name: companyName,
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(EMAILJS_SEND_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        template_params: templateParams,
      }),
    });

    if (!response.ok) {
      const rawBody = await response.text().catch(() => '');
      const details = parseErrorBody(rawBody);
      throw new Error(
        `Failed to send reset email: ${response.status} ${response.statusText}${
          details ? ` - ${details}` : ''
        }`
      );
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('EmailJS request timed out. Please try again.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}