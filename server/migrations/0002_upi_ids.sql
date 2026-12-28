-- Add an optional UPI ID (VPA) for each account.
-- Safe on existing data: the column starts as NULL for every user, and the
-- check only runs when a value is set. The app shows a UPI ID only to people
-- who share a group with its owner.

ALTER TABLE users ADD COLUMN upi_id text;

ALTER TABLE users ADD CONSTRAINT users_upi_id_format CHECK (
  upi_id IS NULL OR (
    upi_id = lower(upi_id)
    AND upi_id ~ '^[a-z0-9][a-z0-9._-]{1,63}@[a-z][a-z0-9]{1,63}$'
  )
);

COMMENT ON COLUMN users.upi_id IS
  'UPI ID (VPA) in lowercase, or NULL when the user has not added one. Shown only to members of shared groups.';
