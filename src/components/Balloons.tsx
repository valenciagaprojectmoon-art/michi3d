import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Html } from "@react-three/drei";
import { cellPosition } from "../game/cubeLayout";
import { indexToCoord } from "../game/logic";
import type { Player } from "../game/logic";
import { skin } from "../game/skin";
import type { ReactionEvent } from "../game/useMultiplayer";
import { ReactionGlyph } from "./reactionIcons";

const LIFE_MS = 3400;

function Balloon({ r, color, position }: { r: ReactionEvent; color: string; position: [number, number, number] }) {
  const [alive, setAlive] = useState(() => Date.now() - r.at < LIFE_MS);
  useEffect(() => {
    if (!alive) return;
    const id = window.setTimeout(() => setAlive(false), Math.max(0, LIFE_MS - (Date.now() - r.at)));
    return () => window.clearTimeout(id);
  }, [alive, r.at]);
  if (!alive) return null;
  return (
    <Html position={position} center zIndexRange={[40, 0]} style={{ pointerEvents: "none" }}>
      <div className="balloon" style={{ "--dx": `${((r.key % 5) - 2) * 14}px` } as CSSProperties}>
        <svg viewBox="0 0 64 84" width={64} height={84} aria-hidden="true">
          <path d="M32 2 C14 2 4 16 4 30 C4 46 18 58 32 62 C46 58 60 46 60 30 C60 16 50 2 32 2 Z" fill={color} stroke="#000" strokeOpacity={0.45} strokeWidth={1.5} />
          <ellipse cx={20} cy={17} rx={5} ry={9} fill="#fff" opacity={0.22} transform="rotate(-25 20 17)" />
          <path d="M28 62 L36 62 L32 68 Z" fill={color} />
          <path d="M32 68 C28 74 36 78 32 84" fill="none" stroke="#cdb990" strokeWidth={1.2} />
          <g transform="translate(18 16) scale(1.1667)" color="#120b05">
            <ReactionGlyph id={r.reaction} />
          </g>
        </svg>
      </div>
    </Html>
  );
}

/** Los globos de reaccion: salen sobre la ultima ficha de quien reacciona (o en el centro si aun no ha puesto ninguna). */
export function Balloons({ reactions, players, size, dimensions, factor }: { reactions: ReactionEvent[]; players: Player[]; size: number; dimensions: number; factor: number }) {
  return (
    <>
      {reactions.map((r) => {
        const base: [number, number, number] = r.index !== undefined ? cellPosition(indexToCoord(r.index, size), size, dimensions, factor) : [0, 0, 0];
        const color = skin(players.find((p) => p.id === r.playerId)?.color ?? "#cdb990");
        return <Balloon key={r.key} r={r} color={color} position={[base[0], base[1] + 0.6, base[2]]} />;
      })}
    </>
  );
}
