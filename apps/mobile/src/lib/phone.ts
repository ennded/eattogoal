/** Keeps the 10 national digits. Handles typing, pasting "+91 98765 43210", "919876543210" or "09876543210". */
export function cleanPhone(input: string): string {
  let digits = input.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length > 10 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.slice(0, 10);
}

/** 9876543210 -> "98765 43210" (as in the mockup). */
export function formatPhone(digits: string): string {
  return digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
}

/** "+919876543210" -> "+91 98765 43210". Anything else is returned unchanged. */
export function formatE164(phone: string): string {
  const match = /^\+91(\d{10})$/.exec(phone);
  return match?.[1] ? `+91 ${formatPhone(match[1])}` : phone;
}
