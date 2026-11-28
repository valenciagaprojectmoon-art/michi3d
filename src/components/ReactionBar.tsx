import { useRef, useState } from "react";
import { useI18n } from "../i18n";
import { REACTIONS } from "../game/protocol";
import type { ReactionId } from "../game/protocol";
import { ReactionGlyph } from "./reactionIcons";

/**
 * Fila de botones con los pictogramas. Cada pulsacion saca un globo sobre tu ultima ficha. En una partida por equipos
 * hay ademas un interruptor para que el globo lo vean todos o solo tu bando. El servidor limita a una cada 1,2 s,
 * y aqui los botones se apagan ese rato para que se note.
 */
export function ReactionBar({ isTeamGame, onReact }: { isTeamGame: boolean; onReact: (reaction: ReactionId, teamOnly: boolean) => void }) {
  const { t } = useI18n();
  const [teamOnly, setTeamOnly] = useState(false);
  const [cooling, setCooling] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const react = (id: ReactionId) => {
    if (cooling) return;
    onReact(id, isTeamGame && teamOnly);
    setCooling(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCooling(false), 1200);
  };

  return (
    <div className="reaction-bar">
      {REACTIONS.map((id) => (
        <button key={id} type="button" aria-label={id} disabled={cooling} onClick={() => react(id)}>
          <svg viewBox="0 0 24 24" width={22} height={22} aria-hidden="true">
            <ReactionGlyph id={id} />
          </svg>
        </button>
      ))}
      {isTeamGame && (
        <button type="button" className="rb-team" aria-pressed={teamOnly} onClick={() => setTeamOnly((v) => !v)}>
          {teamOnly ? t("Mi bando") : t("Todos")}
        </button>
      )}
    </div>
  );
}
