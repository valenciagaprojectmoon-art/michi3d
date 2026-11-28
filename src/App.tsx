import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { loadSession, clearSession } from "./game/session";
import { createInitialState, playMove, resetGame } from "./game/logic";
import type { TimerConfig, LifeConfig, BoardConfig } from "./game/logic";
import type { AbilitiesConfig, AbilityId, ShuffleConfig } from "./game/abilities";
import { isValidCellTarget } from "./game/abilities";
import { useMultiplayer } from "./game/useMultiplayer";
import type { ConnectionPhase } from "./game/useMultiplayer";
import { GameScene } from "./components/GameScene";
import { HUD } from "./components/HUD";
import { Lobby } from "./components/Lobby";
import { AbilityPanel } from "./components/AbilityPanel";
import { DistortedCursor } from "./components/DistortedCursor";
import { ChatPanel } from "./components/ChatPanel";
import { CubeControls } from "./components/CubeControls";
import { defaultSpread } from "./game/cubeLayout";
import { useScreenShake } from "./hooks/useScreenShake";
import { useGameEffects } from "./hooks/useGameEffects";
import { AbilityBurst } from "./components/AbilityBurst";
import { WinBanner } from "./components/WinBanner";
import { SoundToggle } from "./components/SoundToggle";
import { ReactionBar } from "./components/ReactionBar";
import { isTeamGame } from "./game/logic";
import { EventFlash } from "./components/EventFlash";
import type { EventsConfig } from "./game/protocol";

interface CreateRoomOptions {
  timerConfig: TimerConfig;
  lifeConfig: LifeConfig;
  abilitiesConfig: AbilitiesConfig;
  shuffleConfig: ShuffleConfig | null;
  boardConfig: BoardConfig;
  teamsMode?: boolean;
  eventsConfig?: EventsConfig;
}

type PendingAction =
  | { kind: "create"; playerName: string; options: CreateRoomOptions }
  | { kind: "join"; roomCode: string; playerName: string };

type AppMode = { kind: "choosing" } | { kind: "local"; boardConfig: BoardConfig } | { kind: "online"; initialAction: PendingAction };

export default function App() {
  // Si refrescaste la página en mitad de una partida, volvemos a entrar a esa sala sin pasar por el lobby.
  const [mode, setMode] = useState<AppMode>(() => {
    const saved = loadSession();
    return saved
      ? { kind: "online", initialAction: { kind: "join", roomCode: saved.roomCode, playerName: saved.playerName } }
      : { kind: "choosing" };
  });

  if (mode.kind === "local") {
    return <AppLocal boardConfig={mode.boardConfig} onExit={() => setMode({ kind: "choosing" })} />;
  }

  if (mode.kind === "online") {
    return (
      <AppOnline
        onExit={() => {
          clearSession();
          setMode({ kind: "choosing" });
        }}
        initialAction={mode.initialAction}
      />
    );
  }

  // "choosing": formulario inicial. El dato de create/join se guarda directamente
  // en `mode` al hacer la transición, así nunca se pierde al desmontar este componente.
  return (
    <div style={{ width: "100vw", height: "100vh", background: "var(--bg)", position: "relative" }}>
      <Lobby
        onCreateRoom={(playerName, options) =>
          setMode({ kind: "online", initialAction: { kind: "create", playerName, options } })
        }
        onJoinRoom={(roomCode, playerName) =>
          setMode({ kind: "online", initialAction: { kind: "join", roomCode, playerName } })
        }
        onPlayLocal={(boardConfig) => setMode({ kind: "local", boardConfig })}
        errorMessage={null}
        connecting={false}
      />
    </div>
  );
}

// ---------- Modo local: hotseat en el mismo dispositivo (sin red) ----------
// El modo local no ofrece configuración de tiempo/vida/habilidades por ahora:
// es el modo "rápido y simple" sin servidor, y el temporizador/habilidades con
// objetivo necesitan un reloj y una autoridad compartida entre jugadores, que
// en local no aporta nada (todos comparten el mismo dispositivo).

function AppLocal({ onExit, boardConfig }: { onExit: () => void; boardConfig: BoardConfig }) {
  const [state, setState] = useState(() => createInitialState(undefined, undefined, undefined, boardConfig));
  const [spread, setSpread] = useState(() => defaultSpread(boardConfig.size)); // cuánto está abierto el cubo

  const handleCellClick = (index: number) => {
    setState((prev) => playMove(prev, index));
  };

  const handleReset = () => {
    setState((prev) => resetGame(prev));
  };

  const winLine = state.status.kind === "win" ? state.status.line : null;
  const gameActive = state.status.kind === "playing";

  return (
    <div style={{ width: "100vw", height: "100vh", background: "var(--bg)", position: "relative" }}>
      <GameScene
        board={state.board}
        size={state.boardConfig.size}
        dimensions={state.boardConfig.dimensions}
        spread={spread}
        lastMoveIndex={state.lastMoveIndex}
        players={state.players}
        winLine={winLine}
        gameActive={gameActive}
        onCellClick={handleCellClick}
      />
      <CubeControls spread={spread} onChange={setSpread} />
      <HUD game={state} onReset={handleReset} onLeave={onExit} />
    </div>
  );
}

// ---------- Modo online: conecta al servidor, crea o une sala, juega en tiempo real ----------
//
// AppOnline SOLO decide qué pantalla mostrar según la fase de conexión - no
// tiene Hooks propios de "estar jugando" (como useScreenShake). Eso vive en
// AppInRoom, un componente que React monta/desmonta según la fase, en vez de
// compartir el mismo árbol de Hooks que la pantalla de "Conectando..." o de
// error. Esto evita por construcción el error #310 de React (Hooks en orden
// inconsistente entre renders): como AppInRoom es un componente aparte,
// nunca coexiste con menos Hooks que en otro render - simplemente no existe
// hasta que la fase es in_room, y React lo trata como un montaje nuevo, no
// como "el mismo componente con menos Hooks esta vez".

function AppOnline({ onExit, initialAction }: { onExit: () => void; initialAction: PendingAction }) {
  const { t } = useI18n();
  const multiplayer = useMultiplayer();
  const { phase, createRoom, joinRoom } = multiplayer;
  const firedInitialAction = useRef(false);

  // Dispara la acción (crear o unir) exactamente una vez al montar. La guarda con
  // useRef evita reenviarla en re-renders posteriores (p. ej. cuando llega state_update).
  useEffect(() => {
    if (!firedInitialAction.current) {
      firedInitialAction.current = true;
      if (initialAction.kind === "create") {
        createRoom(initialAction.playerName, initialAction.options);
      } else {
        joinRoom(initialAction.roomCode, initialAction.playerName);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase.kind === "in_room") {
    return <AppInRoom phase={phase} multiplayer={multiplayer} onExit={onExit} />;
  }

  return (
    <div style={{ width: "100vw", height: "100vh", background: "var(--bg)", position: "relative" }}>
      {phase.kind === "connecting" && <div style={connectingStyle}>{t("Conectando... si el servidor estaba dormido, puede tardar un minuto.")}</div>}
      {phase.kind === "error" && (
        <div style={{ width: "100vw", height: "100vh", position: "relative" }}>
          <Lobby
            onCreateRoom={createRoom}
            onJoinRoom={joinRoom}
            onPlayLocal={onExit}
            errorMessage={phase.message}
            connecting={false}
          />
        </div>
      )}
    </div>
  );
}

// ---------- Componente separado: solo existe mientras phase.kind === "in_room" ----------

type InRoomPhase = Extract<ConnectionPhase, { kind: "in_room" }>;

function AppInRoom({
  phase,
  multiplayer,
  onExit,
}: {
  phase: InRoomPhase;
  multiplayer: ReturnType<typeof useMultiplayer>;
  onExit: () => void;
}) {
  const { playMove, resetGame, leaveRoom, endGame, setLocked, useAbility, sendChat, rematch, reportMessage, chatMessages, lastNotice, lastAbility, lastBoardEvent, setTeam, reactions, sendReaction, lastEffects } =
    multiplayer;
  const { state, playerId, roomCode } = phase;
  const { t } = useI18n();
  const [spread, setSpread] = useState(() => defaultSpread(state.game.boardConfig.size));

  const lastDistortionRef = useRef<number | null>(null);
  const [pickingCellFor, setPickingCellFor] = useState<AbilityId | null>(null);
  const [pickingCellPrimary, setPickingCellPrimary] = useState<number | undefined>(undefined); // Postcognición: jugador copiado mientras se elige la casilla
  const [distortionForShake, setDistortionForShake] = useState<number | null>(null);
  const shakeOffset = useScreenShake(distortionForShake);
  // una habilidad usada antes de entrar a esta sala no debe animarse ni sonar al montar
  const initialAbilityKey = useRef(lastAbility?.key ?? null);
  const freshAbility = lastAbility && lastAbility.key !== initialAbilityKey.current ? lastAbility : null;
  const initialEventKey = useRef(lastBoardEvent?.key ?? null);
  const freshEvent = lastBoardEvent && lastBoardEvent.key !== initialEventKey.current ? lastBoardEvent : null;
  const lastReaction = reactions[reactions.length - 1];
  const initialReactionKey = useRef(lastReaction?.key ?? null);
  const freshReactionKey = lastReaction && lastReaction.key !== initialReactionKey.current ? lastReaction.key : null;
  useGameEffects(state, playerId, freshAbility ? freshAbility.key : null, freshEvent ? freshEvent.key : null, freshReactionKey);

  const winLine = state.game.status.kind === "win" ? state.game.status.line : null;
  const gameActive = state.game.status.kind === "playing";
  const myPlayer = state.game.players.find((p) => p.id === playerId);
  const isEliminated = myPlayer?.eliminated ?? false;
  const isMyTurn = gameActive && !isEliminated && state.game.players[state.game.currentPlayerIndex]?.id === playerId;
  const isHost = state.hostId === playerId;
  const myAbilities = state.assignedAbilities[playerId] ?? [];

  // El servidor entrega el efecto de Globo de Pintura justo cuando empieza tu turno
  // (ver consumeEffectsForTurn en el servidor). Visualmente, "vivimos" ese debuff
  // mientras dure tu turno: en cuanto isMyTurn se vuelve false, el filtro desaparece
  // solo, sin necesitar temporizador propio en el cliente - coincide exactamente
  // con el timing que ya define el servidor.
  if (isMyTurn) {
    const distortEffect = lastEffects?.find((e) => e.kind === "screen_distort");
    if (distortEffect) lastDistortionRef.current = distortEffect.divergence ?? 5;
  } else if (lastDistortionRef.current !== null) {
    lastDistortionRef.current = null;
  }
  const activeDistortion = isMyTurn ? lastDistortionRef.current : null;

  // Sincroniza activeDistortion al useState que useScreenShake lee, solo
  // cuando CAMBIA (no en cada mensaje de red que no lo toca). Este useEffect
  // ahora vive en un componente que SIEMPRE tiene los mismos Hooks en el
  // mismo orden (AppInRoom no tiene ningún return condicional antes de él),
  // así que no puede volver a producir el error #310.
  useEffect(() => {
    setDistortionForShake(activeDistortion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDistortion]);

  const handleLeave = () => {
    leaveRoom();
    onExit();
  };

  const handleCellClick = (index: number) => {
    if (pickingCellFor) {
      // Modo selección de casilla para una habilidad (ej. Malversión de Fondos):
      // validamos en el cliente igual que cualquier otro bloqueo (evita un viaje
      // de red inútil), y si es válida, la enviamos como objetivo de la habilidad
      // en vez de como una jugada normal.
      if (isValidCellTarget(state.game, playerId, index)) {
        if (pickingCellFor === "postcognicion") {
          // La casilla es el objetivo SECUNDARIO de la habilidad copiada (ej. Malversión de Fondos).
          useAbility("postcognicion", pickingCellPrimary, undefined, undefined, index);
        } else {
          useAbility(pickingCellFor, undefined, index);
        }
      }
      setPickingCellFor(null);
      setPickingCellPrimary(undefined);
      return;
    }
    // Bloqueo también en el cliente: si no es mi turno (o estoy eliminado), ni se
    // envía el mensaje. El servidor igual lo rechazaría, pero esto evita un viaje
    // de red inútil y deja claro visualmente que la casilla no reacciona.
    if (!isMyTurn) return;
    playMove(index);
  };

  return (
    <div style={{ width: "100vw", height: "100vh", background: "var(--bg)", position: "relative" }}>
      {activeDistortion && <DistortedCursor divergence={activeDistortion} />}
      <div
        style={
          activeDistortion
            ? {
                width: "100%",
                height: "100%",
                filter: `hue-rotate(${activeDistortion * 20}deg) blur(${Math.min(activeDistortion, 6) * 0.4}px) saturate(${1 + activeDistortion * 0.15})`,
                transform: `translate(${shakeOffset.x}px, ${shakeOffset.y}px)`,
              }
            : { width: "100%", height: "100%" }
        }
      >
        <GameScene
          board={state.game.board}
          size={state.game.boardConfig.size}
          dimensions={state.game.boardConfig.dimensions}
          spread={spread}
          lastMoveIndex={state.game.lastMoveIndex}
          players={state.game.players}
          winLine={winLine}
          gameActive={gameActive && isMyTurn}
          onCellClick={handleCellClick}
          cellSelectionMode={pickingCellFor ? { myPlayerId: playerId } : undefined}
          boardEvent={freshEvent}
          reactions={reactions}
        />
      </div>
      <CubeControls spread={spread} onChange={setSpread} />
      <HUD
        game={state.game}
        onReset={resetGame}
        roomCode={roomCode}
        myPlayerId={playerId}
        isHost={isHost}
        locked={state.locked}
        onLeave={handleLeave}
        onEndGame={endGame}
        onToggleLocked={setLocked}
        onRematch={rematch}
        onSetTeam={setTeam}
        rematchVotes={state.rematchVotes}
        rematchTotal={state.connectedPlayerIds.length}
      />
      {gameActive && (
        <AbilityPanel
          myPlayerId={playerId}
          isMyTurn={isMyTurn}
          assignedAbilities={myAbilities}
          abilitiesConfig={state.abilitiesConfig}
          players={state.game.players}
          onUseAbility={useAbility}
          onUseAbilityExtras={(ability, targetPlayerId, extras) =>
            useAbility(ability, targetPlayerId, undefined, undefined, undefined, extras)
          }
          papaCaliente={state.papaCaliente}
          acelerador={state.acelerador}
          globalTurnIndex={state.globalTurnIndex}
          onEnterCellTargetMode={(ability, primaryTargetPlayerId) => {
            setPickingCellFor(ability);
            setPickingCellPrimary(primaryTargetPlayerId);
          }}
          onCancelCellTargetMode={() => {
            setPickingCellFor(null);
            setPickingCellPrimary(undefined);
          }}
          allAssigned={state.assignedAbilities}
          onUsePostcognicion={(targetPlayerId, secondary) =>
            useAbility("postcognicion", targetPlayerId, undefined, secondary.playerId, undefined, {
              stepsBack: secondary.stepsBack,
            })
          }
          cellTargetModeActive={pickingCellFor}
          shuffle={state.shuffle}
          noConsumeUsesRemaining={state.noConsumeUsesRemaining}
        />
      )}
      {lastNotice && <div style={noticeStyle}>{lastNotice}</div>}
      {freshAbility && <AbilityBurst key={freshAbility.key} ability={freshAbility.ability} who={freshAbility.playerName} />}
      {freshEvent && freshEvent.kind === "lluvia" && <EventFlash key={freshEvent.key} />}
      <WinBanner status={state.game.status} players={state.game.players} />
      <SoundToggle />
      <ReactionBar isTeamGame={isTeamGame(state.game.players)} onReact={sendReaction} />
      {lastEffects && lastEffects.length > 0 && (
        <div style={effectNoticeStyle}>
          {lastEffects.map((e, i) => (
            <div key={i}>{e.kind === "screen_distort" ? t("¡Te tiraron un Globo de Pintura! Tu pantalla se ve rara este turno.") : t("Te tocó un efecto.")}</div>
          ))}
        </div>
      )}
      <ChatPanel
        messages={chatMessages}
        players={state.game.players}
        myPlayerId={playerId}
        onSendChat={sendChat}
        onReportMessage={reportMessage}
      />
    </div>
  );
}

const connectingStyle: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "var(--muted)",
  fontFamily: "var(--font-body)",
  fontSize: 15,
};

const noticeStyle: React.CSSProperties = {
  position: "absolute",
  bottom: 16,
  left: "50%",
  transform: "translateX(-50%)",
  background: "rgba(15, 11, 8, 0.9)",
  color: "var(--text)",
  padding: "10px 18px",
  borderRadius: 3,
  fontSize: 13,
  fontFamily: "var(--font-body)",
};

const effectNoticeStyle: React.CSSProperties = {
  position: "absolute",
  top: 90,
  left: "50%",
  transform: "translateX(-50%)",
  background: "var(--danger-wash)",
  border: "1px solid var(--danger)",
  color: "var(--danger-soft)",
  padding: "10px 18px",
  borderRadius: 3,
  fontSize: 13,
  fontFamily: "var(--font-body)",
};
