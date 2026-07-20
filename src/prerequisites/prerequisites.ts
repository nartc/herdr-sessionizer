type WhichFn = (bin: string) => string | null | undefined;

export function resolveFzfBin(
  explicit?: string,
  which: WhichFn = Bun.which
): string {
  if (explicit) return explicit;

  const found = which("fzf");
  if (found) return found;

  throw new Error(fzfMissingMessage());
}

export function fzfMissingMessage(): string {
  return [
    "fzf is required for Sessionizer picker flows but was not found on PATH.",
    "Install it, then retry:",
    "  brew install fzf",
    "  Docs: https://github.com/junegunn/fzf#installation",
  ].join("\n");
}

export function resolveFdBin(
  explicit?: string,
  which: WhichFn = Bun.which
): string {
  if (explicit) return explicit;

  const found = which("fd");
  if (found) return found;

  throw new Error(fdMissingMessage());
}

export function fdMissingMessage(): string {
  return [
    "fd is required for Sessionizer directory sources but was not found on PATH.",
    "Install it, then retry:",
    "  brew install fd",
    "  Docs: https://github.com/sharkdp/fd#installation",
  ].join("\n");
}
