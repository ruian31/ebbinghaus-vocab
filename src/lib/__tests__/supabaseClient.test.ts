import { describe, expect, it } from 'vitest';
import {
  authEmailToDisplayName,
  USERNAME_EMAIL_DOMAIN,
  usernameToAuthEmail,
  validateUsername,
} from '../supabaseClient';

describe('supabaseClient username helpers', () => {
  it('validates usernames cleanly', () => {
    expect(validateUsername('')).toBeTruthy();
    expect(validateUsername('a')).toBeTruthy();
    expect(validateUsername('bad name!')).toBeTruthy();
    expect(validateUsername('ryan')).toBeNull();
    expect(validateUsername('ryan_2026-ok')).toBeNull();
    expect(validateUsername('ryan@example.com')).toBeNull();
  });

  it('maps pure username to internal auth email and back cleanly', () => {
    const mapped = usernameToAuthEmail('  Ryan_01 ');
    expect(mapped).toBe(`ryan_01@${USERNAME_EMAIL_DOMAIN}`);
    expect(authEmailToDisplayName(mapped)).toBe('ryan_01');
  });

  it('preserves real email addresses when provided directly', () => {
    expect(usernameToAuthEmail('User@Example.com')).toBe('user@example.com');
    expect(authEmailToDisplayName('user@example.com')).toBe('user@example.com');
  });
});
