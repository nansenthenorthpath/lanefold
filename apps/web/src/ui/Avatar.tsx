function hash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index += 1) result = (result * 31 + value.charCodeAt(index)) >>> 0;
  return result;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

export function hueOf(seed: string): number {
  return (hash(seed) * 47) % 360;
}

export function Avatar({ name, seed, size = 24 }: { name: string; seed?: string; size?: number }) {
  const hue = hueOf(seed ?? name);
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.42)), ['--hue' as string]: hue }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function boardColor(id: string): string {
  return `oklch(0.66 0.11 ${hueOf(id)})`;
}
