// Returns one readable letter for an avatar placeholder.
export function avatarInitial(name: string) {
  const trimmed = name.trim();
  return trimmed ? Array.from(trimmed)[0].toUpperCase() : "?";
}
