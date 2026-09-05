export class DuplicateMusicRequestError extends Error {
  constructor(requestId: string) {
    super(`Music request ${requestId} is already active.`);
    this.name = "DuplicateMusicRequestError";
  }
}

export class MusicRequestRegistry {
  private readonly activeRequests = new Map<string, AbortController>();

  register(requestId: string): AbortSignal {
    if (this.activeRequests.has(requestId)) {
      throw new DuplicateMusicRequestError(requestId);
    }
    const controller = new AbortController();
    this.activeRequests.set(requestId, controller);
    return controller.signal;
  }

  cancel(requestId: string): boolean {
    const controller = this.activeRequests.get(requestId);
    if (!controller) {
      return false;
    }
    controller.abort();
    return true;
  }

  release(requestId: string): void {
    this.activeRequests.delete(requestId);
  }

  has(requestId: string): boolean {
    return this.activeRequests.has(requestId);
  }
}
