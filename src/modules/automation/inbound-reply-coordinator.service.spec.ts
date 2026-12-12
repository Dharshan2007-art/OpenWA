import { InboundReplyCoordinator } from './inbound-reply-coordinator.service';

describe('InboundReplyCoordinator', () => {
  it('allows only the first claimant', () => {
    const c = new InboundReplyCoordinator();
    expect(c.tryClaim('session:1', 'wamid.1', 'rules')).toBe(true);
    expect(c.tryClaim('session:1', 'wamid.1', 'gemini')).toBe(false);
    expect(c.wasClaimed('session:1', 'wamid.1')).toBe(true);
    expect(c.tryClaim('session:1', 'wamid.2', 'gemini')).toBe(true);
  });
});
