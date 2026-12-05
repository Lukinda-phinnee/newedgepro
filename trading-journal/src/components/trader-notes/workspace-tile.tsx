export function WorkspaceTile({
  name,
  icon,
  size = 40,
  className = "",
}: {
  name: string;
  icon?: string | null;
  size?: number;
  className?: string;
}) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "W";
  const fontSize = size >= 44 ? 18 : size >= 36 ? 15 : size >= 28 ? 12 : 11;

  return (
    <span
      aria-hidden="true"
      className={`tn-workspace-tile inline-flex shrink-0 select-none items-center justify-center font-semibold ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: size >= 36 ? 10 : 7,
        fontSize: icon ? Math.max(fontSize, size >= 22 ? 14 : 11) : fontSize,
        lineHeight: 1,
      }}
    >
      {icon || initial}
    </span>
  );
}

export function initialsFor(name: string | null, email: string): string {
  const source = (name ?? "").trim();
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }
  return email.slice(0, 2).toUpperCase();
}
