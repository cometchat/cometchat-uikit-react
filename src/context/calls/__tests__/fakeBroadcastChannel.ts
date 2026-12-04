/**
 * A `BroadcastChannel` for tests: delivers at once to the other open channels of the same name,
 * never to the sender, as the browser does between tabs. `otherTab(name)` opens one as a test's
 * stand-in for another tab.
 */
type Listener = (event: MessageEvent) => void;

export class FakeBroadcastChannel {
  static open = new Set<FakeBroadcastChannel>();

  readonly name: string;
  onmessage: Listener | null = null;
  readonly received: unknown[] = [];
  closed = false;

  constructor(name: string) {
    this.name = name;
    FakeBroadcastChannel.open.add(this);
  }

  postMessage(data: unknown): void {
    if (this.closed) throw new Error('InvalidStateError: the channel is closed');
    FakeBroadcastChannel.open.forEach(channel => {
      if (channel === this || channel.name !== this.name) return;
      channel.received.push(data);
      channel.onmessage?.({ data } as MessageEvent);
    });
  }

  close(): void {
    this.closed = true;
    FakeBroadcastChannel.open.delete(this);
  }

  static otherTab(name: string): FakeBroadcastChannel {
    return new FakeBroadcastChannel(name);
  }

  static reset(): void {
    FakeBroadcastChannel.open.forEach(channel => {
      channel.close();
    });
  }
}
