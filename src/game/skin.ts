// Los colores de jugador llegan del servidor en tonos neon. Aqui se pasan a la paleta de la interfaz.
const SKIN: Record<string, string> = {
  "#ff5c5c": "#c9432e",
  "#5c9dff": "#5b9fc4",
  "#5cff8f": "#7f9f55",
  "#ffd75c": "#c9a13a",
  "#ff9a3c": "#c8793a",
  "#c77dff": "#8f6bb3",
  "#3ce6d2": "#4a9c93",
  "#ff7ab8": "#b8577f",
  "#a3e635": "#9aa83a",
  "#7a8cff": "#6674b0",
  "#f5f5dc": "#cfc6a8",
  "#b5651d": "#8a5a30",
  "#00b8d9": "#3f93a8",
  "#e6194b": "#a8334a",
  "#9a9a9a": "#8a8680",
  "#ffb3a7": "#c08a80",
};
export function skin(color: string): string {
  return SKIN[color.toLowerCase()] ?? color;
}
