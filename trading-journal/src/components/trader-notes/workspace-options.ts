export const WORKSPACE_ICONS = [
  "📁", "📝", "📈", "📊", "💡", "📚", "🎯", "🧠", "💹", "🔍", "✅", "⚠️", "🗓️", "🌅",
  "📉", "💰", "💵", "💎", "🏦", "🪙", "🧾", "📌", "📍", "🗂️", "📂", "📋", "📓", "📔",
  "📒", "📕", "📗", "📘", "📙", "🔖", "✏️", "🖊️", "🖋️", "🖌️", "🧮", "🧭", "🔔", "🔒",
  "🔑", "⚙️", "🛠️", "🧰", "🗃️", "📅", "⏰", "⏳", "🔗", "⭐", "🌟", "✨", "🔥", "⚡",
  "🌈", "☀️", "🌙", "☁️", "🌊", "🌿", "🍀", "🌱", "🌻", "🌵", "🌴", "🌸", "🍁", "❄️",
  "🎨", "🎓", "🏆", "🥇", "🎖️", "🚀", "✈️", "🚢", "🏠", "🏢", "🏗️", "🧱", "🪴", "🪄",
  "❤️", "💜", "💙", "💚", "🧡", "🖤", "🤍", "💬", "💭", "📣", "📢", "🔊", "👀", "🤝",
  "💼", "🧑‍💻", "👩‍💻", "🧑‍🎓", "🗺️", "🌍", "🧪", "🧬", "🔬", "🔭", "🧩", "🎲", "🎵", "🎧",
] as const;

export type WorkspaceIcon = (typeof WORKSPACE_ICONS)[number];

export const DEFAULT_WORKSPACE_ICON: WorkspaceIcon = "📁";
export const DEFAULT_WORKSPACE_COVER = "/trader-notes/workspacecover.webp";
export const WORKSPACE_COVERS = [
  DEFAULT_WORKSPACE_COVER,
  "/trader-notes/cover-ocean.svg",
  "/trader-notes/cover-violet.svg",
  "/trader-notes/cover-sage.svg",
] as const;
export type WorkspaceCover = (typeof WORKSPACE_COVERS)[number];
