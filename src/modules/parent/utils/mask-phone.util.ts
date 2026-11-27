/** PAR-08 — hide the driver number unless the org opts in. */
export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return '****';
  const tail = digits.slice(-4);
  const prefix = phone.startsWith('+') ? `+${digits.slice(0, digits.length - 10) || digits.slice(0, 2)}` : '';
  return `${prefix || phone.slice(0, 3)}******${tail}`;
}
