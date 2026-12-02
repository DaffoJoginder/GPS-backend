import type {
  PushMessage,
  PushProvider,
  PushSendResult,
  PushTargetPlatform,
} from "../push-provider.js";

/**
 * Sends each registration through the provider for its platform (web →
 * Web Push, android/ios → FCM) and merges the results. One message is
 * split per provider; a provider that throws counts as accepting nothing,
 * unless every provider threw (then the error propagates, so the outbox
 * retries).
 */
export class RoutingPushProvider implements PushProvider {
  constructor(
    private readonly providers: Record<PushTargetPlatform, PushProvider>,
  ) {}

  async send(message: PushMessage): Promise<PushSendResult> {
    const groups = new Map<PushProvider, PushMessage["targets"]>();
    for (const target of message.targets) {
      const provider = this.providers[target.platform];
      if (!provider) continue;
      groups.set(provider, [...(groups.get(provider) ?? []), target]);
    }
    const settled = await Promise.allSettled(
      [...groups].map(([provider, targets]) =>
        provider.send({ ...message, targets }),
      ),
    );
    const result: PushSendResult = { accepted: 0, invalidTokens: [] };
    let firstError: unknown = null;
    for (const outcome of settled) {
      if (outcome.status === "fulfilled") {
        result.accepted += outcome.value.accepted;
        result.invalidTokens.push(...outcome.value.invalidTokens);
      } else {
        firstError ??= outcome.reason;
      }
    }
    if (firstError && settled.every((o) => o.status === "rejected")) {
      throw firstError;
    }
    return result;
  }
}
