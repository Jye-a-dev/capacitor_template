import { z } from 'zod';

const envSchema = z.object({
  APP_URL: z.string().url('APP_URL must be a valid URL'),
  API_BASE_URL: z.string().url('API_BASE_URL must be a valid URL'),
  MODE: z.enum(['development', 'production', 'test']).default('development'),
});

const rawEnv = {
  APP_URL: import.meta.env.VITE_APP_URL ?? 'http://localhost:8000',
  API_BASE_URL: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000/api',
  MODE: import.meta.env.MODE,
};

const parsed = envSchema.safeParse(rawEnv);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;
