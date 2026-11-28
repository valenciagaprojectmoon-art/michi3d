import type { ReactionId } from "../game/protocol";

/**
 * Dibujos de los globos de reaccion (sin letras). Cada uno se pinta en una cuadricula de 24x24 con el color
 * del texto actual (currentColor), asi sirven igual en la barra de botones que dentro de un globo.
 */
export function ReactionGlyph({ id }: { id: ReactionId }) {
  const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  switch (id) {
    case "risa":
      return (
        <g {...line}>
          <circle cx={12} cy={12} r={9} />
          <circle cx={9} cy={10} r={1} fill="currentColor" stroke="none" />
          <circle cx={15} cy={10} r={1} fill="currentColor" stroke="none" />
          <path d="M7.5 14 Q12 19.5 16.5 14" />
        </g>
      );
    case "calavera":
      return (
        <g {...line}>
          <path d="M12 3.5 C7.5 3.5 5 6.6 5 10.5 c0 2.3 1 3.8 2.5 4.7 V19 h9 v-3.8 c1.5-0.9 2.5-2.4 2.5-4.7 C19 6.6 16.5 3.5 12 3.5 z" />
          <path d="M10 19 v-2.4 M12 19 v-2.4 M14 19 v-2.4" />
          <circle cx={9.5} cy={11} r={1.7} fill="currentColor" stroke="none" />
          <circle cx={14.5} cy={11} r={1.7} fill="currentColor" stroke="none" />
        </g>
      );
    case "fuego":
      return <path {...line} d="M12 3 C13 7 18 9 18 14.5 a6 6 0 0 1 -12 0 c0 -2.6 1.4 -4 2.6 -5.2 C9 11 10 11.5 10.8 11.5 C10 8.5 10.8 5.5 12 3 z" />;
    case "ojo":
      return (
        <g {...line}>
          <path d="M2.5 12 C5 7.5 8.5 5.5 12 5.5 s7 2 9.5 6.5 C19 16.5 15.5 18.5 12 18.5 S5 16.5 2.5 12 z" />
          <circle cx={12} cy={12} r={3} />
          <circle cx={12} cy={12} r={1} fill="currentColor" stroke="none" />
        </g>
      );
    case "rayo":
      return <polygon {...line} points="13,2 5,13.5 11,13.5 10,22 19,10 13,10" />;
    case "corona":
      return (
        <g {...line}>
          <path d="M4 18 L3.5 8 L8.5 12 L12 6 L15.5 12 L20.5 8 L20 18 Z" />
          <path d="M4 20.5 H20" />
        </g>
      );
    case "daga":
      return (
        <g {...line}>
          <path d="M12 2.5 L14.5 14 H9.5 Z" />
          <path d="M7 14 H17 M12 14 V19.5" />
          <circle cx={12} cy={21} r={1.1} fill="currentColor" stroke="none" />
        </g>
      );
    case "lagrima":
      return (
        <g {...line}>
          <path d="M12 3 C12 3 5.5 10.5 5.5 14.5 a6.5 6.5 0 0 0 13 0 C18.5 10.5 12 3 12 3 z" />
          <path d="M9 15 a3 3 0 0 0 2.2 2.6" />
        </g>
      );
  }
}
