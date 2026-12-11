# Database Schema Documentation

The authoritative SQL schema is located at `backend/schema.sql`. It runs on SQLite (via `sql.js` with atomic disk persistence, requiring zero C++ build tools on Windows 11) and uses standard SQL types so migrating to PostgreSQL later is straightforward.

## Tables

1. **`users`**: Stores account identity (`id`, optional unique `email`, scrypt `password_hash`, `display_name`, `is_guest`) and privacy/personality controls (`memory_enabled`, `retention_days`, `personality_json`).
2. **`sessions`**: Stores HMAC-SHA256 hashed session tokens (`token_hash`), `expires_at`, and `revoked_at` so tokens can be revoked immediately on logout or account deletion.
3. **`conversation_sessions`**: Stores per-user chat threads (`id`, `user_id`, `title`, `summary`, `use_memory`, timestamps).
4. **`messages`**: Stores ordered chat turns (`id`, `session_id`, `user_id`, `role`, `content`, `expression`, `created_at`).
5. **`memories`**: Stores categorized user-controlled memories (`preference`, `personal_info`, `conversation_summary`, `ongoing_project`, `frequent_topic`, `reminder_fact`), `is_sensitive` flag, `status` (`active` or `pending_consent`), and `confidence`.
6. **`usage_logs`**: Tracks per-user daily message counts and token usage (`user_id`, `day_key`, `provider`, `model`, `prompt_tokens`, `completion_tokens`) to enforce daily quotas and monitor inference spend.

## Isolation & Cascade Deletion

Every user-owned table carries a `user_id` column with `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`, and every SQL query in `MemoryService` and `ConversationService` filters explicitly with `WHERE user_id = ?`. Deleting an account removes all dependent rows cleanly.
