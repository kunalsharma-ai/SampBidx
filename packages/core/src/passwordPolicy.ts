export interface PasswordPolicy { minLength: number; requireUpper: boolean; requireLower: boolean; requireDigit: boolean; requireSymbol: boolean }
export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = { minLength: 12, requireUpper: true, requireLower: true, requireDigit: true, requireSymbol: true };

export function passwordProblems(pw: string, policy: PasswordPolicy = DEFAULT_PASSWORD_POLICY, context: string[] = []): string[] {
  const p: string[] = [];
  if (pw.length < policy.minLength) p.push(`Use at least ${policy.minLength} characters`);
  if (pw.length > 256) p.push("Use at most 256 characters");
  if (policy.requireUpper && !/[A-Z]/.test(pw)) p.push("Add an uppercase letter");
  if (policy.requireLower && !/[a-z]/.test(pw)) p.push("Add a lowercase letter");
  if (policy.requireDigit && !/[0-9]/.test(pw)) p.push("Add a number");
  if (policy.requireSymbol && !/[^A-Za-z0-9]/.test(pw)) p.push("Add a symbol");
  const lower = pw.toLowerCase();
  for (const c of context) if (c && c.length >= 4 && lower.includes(c.toLowerCase())) p.push("Do not include your name or email");
  return [...new Set(p)];
}
