import { BadRequestException, ServiceUnavailableException } from "@nestjs/common";

/**
 * Optional "are you human" check for public sign-up. Off until the server sets SIGNUP_CAPTCHA_PROVIDER (turnstile or
 * hcaptcha), SIGNUP_CAPTCHA_SITE_KEY and SIGNUP_CAPTCHA_SECRET. Both services verify answers the same way.
 */
const VERIFY: Record<string, string> = { turnstile: "https://challenges.cloudflare.com/turnstile/v0/siteverify", hcaptcha: "https://api.hcaptcha.com/siteverify" };

export function captcha(): { provider: string; siteKey: string } | null {
  const provider = (process.env.SIGNUP_CAPTCHA_PROVIDER ?? "").toLowerCase(), siteKey = process.env.SIGNUP_CAPTCHA_SITE_KEY;
  return VERIFY[provider] && siteKey && process.env.SIGNUP_CAPTCHA_SECRET ? { provider, siteKey } : null;
}

export async function checkHuman(answer: string | undefined, fetcher: typeof fetch = fetch) {
  const c = captcha();
  if (!c) return;
  const bad = () => new BadRequestException({ message: "Please confirm that you are human", fields: [{ path: "captcha", message: "Please confirm that you are human" }] });
  if (!answer) throw bad();
  let r: { success?: boolean };
  try {
    r = (await (await fetcher(VERIFY[c.provider], { method: "POST", body: new URLSearchParams({ secret: process.env.SIGNUP_CAPTCHA_SECRET as string, response: answer }), signal: AbortSignal.timeout(8000) })).json()) as { success?: boolean };
  } catch { throw new ServiceUnavailableException("The human check could not be reached. Try again in a moment."); }
  if (!r.success) throw bad();
}
