/** Seed and demo-password lines stay out of production logs. */
export function isDevelopment() {
  return process.env.NODE_ENV !== 'production';
}

export function logSeed(logger: { log: (message: string) => void }, message: string) {
  if (isDevelopment()) logger.log(message);
}
