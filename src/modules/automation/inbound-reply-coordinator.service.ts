import { Injectable } from '@nestjs/common';

/**
 * In-process first-claim lock so rule-based automation and Gemini never both reply
 * to the same inbound WhatsApp message. Per-process is enough on Render Free (single instance).
 */
@Injectable()
export class InboundReplyCoordinator {
  private readonly claimed = new Map<string, number>();
  private readonly TTL_MS = 15 * 60 * 1000;
  private readonly MAX = 20_000;

  /** Returns true if this caller won the claim (first wins). */
  tryClaim(connectionKey: string, waMessageId: string, claimant: 'rules' | 'gemini'): boolean {
    this.sweep();
    const key = `${connectionKey}:${waMessageId}`;
    if (this.claimed.has(key)) return false;
    if (this.claimed.size >= this.MAX) this.sweep(true);
    this.claimed.set(key, Date.now());
    void claimant;
    return true;
  }

  wasClaimed(connectionKey: string, waMessageId: string): boolean {
    return this.claimed.has(`${connectionKey}:${waMessageId}`);
  }

  private sweep(force = false): void {
    const now = Date.now();
    if (!force && this.claimed.size < this.MAX / 2) {
      // Opportunistic TTL cleanup only when growing.
      if (this.claimed.size < 1000) return;
    }
    for (const [k, at] of this.claimed) {
      if (now - at > this.TTL_MS) this.claimed.delete(k);
    }
  }
}
