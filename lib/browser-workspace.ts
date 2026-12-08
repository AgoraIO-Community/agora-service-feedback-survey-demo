let bootstrap: Promise<void> | null = null;

// Share initialization between the workspace and voice start, including remounts.
export function ensureWorkspaceSession(): Promise<void> {
  bootstrap ??= fetch('/api/workspace', {
    method: 'HEAD',
    cache: 'no-store',
    signal: AbortSignal.timeout(3000),
  }).then((response) => {
    if (!response.ok) throw new Error('Could not open the sandbox workspace.');
  }).catch((error: unknown) => {
    bootstrap = null;
    throw error;
  });
  return bootstrap;
}
