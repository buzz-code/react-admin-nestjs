import { request } from '@playwright/test';

const API_BASE_URL = process.env.E2E_API_URL || 'http://localhost:3001';

/**
 * Registers a fresh test user directly against the API (same endpoint and
 * pattern already proven in server/test/*.e2e-spec.ts) rather than relying on
 * seeded DB fixtures, whose password hashes aren't real bcrypt hashes of any
 * known password.
 */
export async function registerTestUser() {
  const apiContext = await request.newContext();
  try {
    const username = `pw_e2e_user_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const password = 'TestPass_123';
    const res = await apiContext.post(`${API_BASE_URL}/auth/register`, {
      data: { username, password, name: 'Playwright E2E' },
    });
    if (!res.ok()) {
      throw new Error(`Failed to register test user: ${res.status()} ${await res.text()}`);
    }
    return { username, password };
  } finally {
    await apiContext.dispose();
  }
}

/** Logs a registered user in through the actual UI form, from /login. */
export async function loginThroughUi(page, username: string, password: string) {
  await page.goto('/login');
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: /login|sign in|התחבר|כניסה/i }).click();
  await page.getByRole('menuitem').first().waitFor({ state: 'visible', timeout: 15000 });
}
