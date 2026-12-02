import type { Knex } from "knex";

/**
 * Web Push (VAPID) subscriptions next to native FCM tokens. A web
 * registration's `token` is its PushSubscription endpoint (an https URL)
 * and needs the subscription's `p256dh` and `auth` keys to encrypt a
 * payload; FCM tokens leave them null. Platforms move to the lowercase
 * values the API speaks ('web' | 'android' | 'ios').
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("user_push_tokens", (table) => {
    table.text("p256dh");
    table.text("auth");
  });
  await knex.raw(
    "ALTER TABLE user_push_tokens DROP CONSTRAINT user_push_tokens_platform_check",
  );
  await knex.raw("UPDATE user_push_tokens SET platform = lower(platform)");
  await knex.raw(
    "ALTER TABLE user_push_tokens ADD CONSTRAINT user_push_tokens_platform_check CHECK (platform IN ('web','android','ios'))",
  );
  await knex.raw(
    "ALTER TABLE user_push_tokens ADD CONSTRAINT user_push_tokens_web_keys_check CHECK (platform <> 'web' OR (p256dh IS NOT NULL AND auth IS NOT NULL))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(
    "ALTER TABLE user_push_tokens DROP CONSTRAINT user_push_tokens_web_keys_check",
  );
  await knex.raw(
    "ALTER TABLE user_push_tokens DROP CONSTRAINT user_push_tokens_platform_check",
  );
  await knex.raw("UPDATE user_push_tokens SET platform = upper(platform)");
  await knex.raw(
    "ALTER TABLE user_push_tokens ADD CONSTRAINT user_push_tokens_platform_check CHECK (platform IN ('WEB','IOS','ANDROID'))",
  );
  await knex.schema.alterTable("user_push_tokens", (table) => {
    table.dropColumn("p256dh");
    table.dropColumn("auth");
  });
}
