-- SplitEasy initial schema.
-- Money is stored as integer paise. Rupee values never use floating-point maths.
-- Balances are not stored; they are calculated from expenses, splits, and settlements.

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT users_email_format CHECK (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  CONSTRAINT users_email_length CHECK (char_length(email) <= 254),
  CONSTRAINT users_name_check CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  CONSTRAINT users_password_hash_not_blank CHECK (btrim(password_hash) <> ''),
  CONSTRAINT users_email_unique UNIQUE (email)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessions_token_hash_unique UNIQUE (token_hash),
  CONSTRAINT sessions_token_hash_not_blank CHECK (btrim(token_hash) <> ''),
  CONSTRAINT sessions_expires_after_creation CHECK (expires_at > created_at)
);

CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT groups_name_check CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80)
);

CREATE TABLE group_members (
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);

CREATE INDEX group_members_user_id_idx ON group_members (user_id);

-- Invite links are reusable. Any valid link can add more than one new member
-- until it expires or is revoked. Only the hash of the link token is stored.
CREATE TABLE group_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  created_by uuid NOT NULL,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT group_invites_token_hash_unique UNIQUE (token_hash),
  CONSTRAINT group_invites_token_hash_not_blank CHECK (btrim(token_hash) <> ''),
  CONSTRAINT group_invites_expiry_after_creation CHECK (expires_at > created_at),
  CONSTRAINT group_invites_revoked_after_creation CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  CONSTRAINT group_invites_creator_membership_fk
    FOREIGN KEY (group_id, created_by) REFERENCES group_members(group_id, user_id)
);

CREATE INDEX group_invites_group_id_idx ON group_invites (group_id);

CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  description text NOT NULL,
  amount_paise bigint NOT NULL,
  -- Calendar date the expense was paid. created_at is the time it was entered.
  expense_date date NOT NULL,
  split_method text NOT NULL,
  paid_by uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expenses_amount_check CHECK (amount_paise > 0 AND amount_paise <= 1000000000),
  CONSTRAINT expenses_description_check
    CHECK (description = btrim(description) AND char_length(description) BETWEEN 1 AND 120),
  CONSTRAINT expenses_split_method_check
    CHECK (split_method IN ('equal', 'exact', 'percentage')),
  CONSTRAINT expenses_payer_membership_fk
    FOREIGN KEY (group_id, paid_by) REFERENCES group_members(group_id, user_id),
  CONSTRAINT expenses_creator_membership_fk
    FOREIGN KEY (group_id, created_by) REFERENCES group_members(group_id, user_id),
  -- Allows expense_splits to prove that a split belongs to the same group.
  CONSTRAINT expenses_id_group_unique UNIQUE (id, group_id)
);

CREATE INDEX expenses_group_date_idx
  ON expenses (group_id, expense_date DESC, created_at DESC);

CREATE TABLE expense_splits (
  expense_id uuid NOT NULL,
  group_id uuid NOT NULL,
  user_id uuid NOT NULL,
  share_paise bigint NOT NULL,
  -- Set only for percentage splits. The service checks that percentages sum to 10000.
  percent_bp integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (expense_id, user_id),
  CONSTRAINT expense_splits_share_check
    CHECK (share_paise > 0 AND share_paise <= 1000000000),
  CONSTRAINT expense_splits_percent_bp_check
    CHECK (percent_bp IS NULL OR percent_bp BETWEEN 1 AND 10000),
  CONSTRAINT expense_splits_expense_fk
    FOREIGN KEY (expense_id, group_id) REFERENCES expenses(id, group_id) ON DELETE CASCADE,
  CONSTRAINT expense_splits_member_fk
    FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id)
);

CREATE INDEX expense_splits_group_user_idx ON expense_splits (group_id, user_id);

CREATE TABLE settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  from_user_id uuid NOT NULL,
  to_user_id uuid NOT NULL,
  amount_paise bigint NOT NULL,
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT settlements_amount_check
    CHECK (amount_paise > 0 AND amount_paise <= 1000000000),
  CONSTRAINT settlements_distinct_parties_check CHECK (from_user_id <> to_user_id),
  CONSTRAINT settlements_from_member_fk
    FOREIGN KEY (group_id, from_user_id) REFERENCES group_members(group_id, user_id),
  CONSTRAINT settlements_to_member_fk
    FOREIGN KEY (group_id, to_user_id) REFERENCES group_members(group_id, user_id),
  CONSTRAINT settlements_recorder_membership_fk
    FOREIGN KEY (group_id, recorded_by) REFERENCES group_members(group_id, user_id)
);

CREATE INDEX settlements_group_id_idx ON settlements (group_id, created_at);

COMMENT ON TABLE group_invites IS
  'Reusable invite links. A link can add more than one new member until expires_at (or revoked_at).';
COMMENT ON COLUMN expenses.expense_date IS
  'Calendar date the expense was paid, separate from created_at (the time it was entered).';
