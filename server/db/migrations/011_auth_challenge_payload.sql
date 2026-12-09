-- Store pending passkey signup/link context on short-lived WebAuthn challenges.
ALTER TABLE auth_challenges ADD COLUMN payload TEXT;
