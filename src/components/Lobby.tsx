import { useEffect, useState } from "react";
import { FRAME } from "../ui/frame";
import { Backdrop, Rule, Tesseract } from "./LobbyDecor";
import { useI18n, legalHref } from "../i18n";
import { ABILITY_INFO } from "../game/abilityInfo";
import { PRESET_ABILITIES, randomAbilities } from "../game/presets";
import { useAuth } from "../hooks/useAuth";
import { AuthBox } from "./AuthBox";
import { Leaderboard } from "./Leaderboard";
import { fetchLeaderboard } from "../game/leaderboard";
import type { LeaderboardRow } from "../game/leaderboard";
import type { ChangeEvent } from "react";
import type { TimerConfig, TimeoutAction, LifeConfig, BoardConfig } from "../game/logic";
import { normalizeBoardConfig, maxBoardSize, fractalCellsPerLevel, fractalDimension, MIN_BOARD_SIZE, MIN_LINE_LENGTH, MIN_BOARD_SIZE_5D, MIN_LINE_LENGTH_5D } from "../game/logic";
import type { AbilitiesConfig, AbilityId, ShuffleConfig } from "../game/abilities";
import type { BoardEventKind, EventsConfig } from "../game/protocol";

interface LobbyProps {
  onCreateRoom: (
    playerName: string,
    options: {
      timerConfig: TimerConfig;
      lifeConfig: LifeConfig;
      abilitiesConfig: AbilitiesConfig;
      shuffleConfig: ShuffleConfig | null;
      boardConfig: BoardConfig;
      teamsMode?: boolean;
      eventsConfig?: EventsConfig;
    }
  ) => void;
  onJoinRoom: (roomCode: string, playerName: string) => void;
  onPlayLocal: (boardConfig: BoardConfig) => void;
  errorMessage: string | null;
  connecting: boolean;
}

type LobbyMode = "choose" | "configure" | "join";

/**
 * Habilidades ya conectadas al servidor y disponibles para elegir en el lobby.
 * Con Acelerador de Partículas el catálogo completo está disponible.
 */
const EVENT_ORDER: BoardEventKind[] = ["marea", "revuelta", "agujero", "lluvia"];
// Nombres de los eventos: se escriben en el menu con la funcion t y el texto literal para que la prueba de traducciones los vea.

const AVAILABLE_ABILITIES: AbilityId[] = [
  "chicharron",
  "goyslop",
  "balanza",
  "globo_pintura",
  "reloj_roto",
  "malversion_fondos",
  "postcognicion",
  "brujula_mal_imantada",
  "papa_caliente",
  "acelerador_particulas",
];

const ABILITY_LABELS: Record<AbilityId, string> = {
  papa_caliente: "Papa Caliente",
  chicharron: "Chicharrón",
  postcognicion: "Postcognición",
  acelerador_particulas: "Acelerador de Partículas",
  globo_pintura: "Globo de Pintura",
  balanza: "Balanza",
  reloj_roto: "Reloj Roto",
  brujula_mal_imantada: "Brújula Mal Imantada",
  goyslop: "Goyslop",
  malversion_fondos: "Malversión de Fondos",
  traicion: "Traición",
};

/** Código de sala del enlace de invitación (?sala=ABCD), o "" si no hay o no es válido. */
function inviteCodeFromUrl(): string {
  try {
    const code = new URLSearchParams(window.location.search).get("sala");
    return code && /^[A-Za-z0-9]{4}$/.test(code) ? code.toUpperCase() : "";
  } catch {
    return "";
  }
}

export function Lobby({ onCreateRoom, onJoinRoom, onPlayLocal, errorMessage, connecting }: LobbyProps) {
  const { t, tx, lang } = useI18n();
  const auth = useAuth();
  const [board, setBoard] = useState<LeaderboardRow[] | null | "loading" | "closed">("closed"); // la clasificación se carga al abrirla
  const [name, setName] = useState("");
  // Si se abrió un enlace de invitación (?sala=ABCD), arrancamos directo en "unirme" con el código puesto.
  const inviteCode = inviteCodeFromUrl();
  const [roomCodeInput, setRoomCodeInput] = useState(inviteCode);
  const [mode, setMode] = useState<LobbyMode>(inviteCode ? "join" : "choose");

  // Configuración de tiempo, solo relevante en modo "configure".
  const [timeMode, setTimeMode] = useState<TimerConfig["mode"]>("none");
  const [secondsPerTurn, setSecondsPerTurn] = useState(20);
  const [onTimeout, setOnTimeout] = useState<TimeoutAction>("skip_turn");
  const [damageOnTimeout, setDamageOnTimeout] = useState(1);

  // Configuración de vida: SIEMPRE presente, independiente del timer.
  const [startingLife, setStartingLife] = useState(10);

  // Configuración de habilidades: cuáles están activas, con sus parámetros.
  const [enabledAbilities, setEnabledAbilities] = useState<Set<AbilityId>>(new Set());
  const [chicharronCuracion, setChicharronCuracion] = useState(3);
  const [goyslopCuracion, setGoyslopCuracion] = useState(4);
  const [goyslopPerdidaMaxima, setGoyslopPerdidaMaxima] = useState(2);
  const [globoDivergencia, setGloboDivergencia] = useState(5);
  const [dimensions, setDimensions] = useState<3 | 4 | 5>(3); // 3D (cubo), 4D (hipercubo) o la categoría aparte de 5D
  const [fractalLevel, setFractalLevel] = useState<0 | 1 | 2>(0); // 0 = tablero normal, 1 o 2 = esponja fractal con huecos
  const [boardSize, setBoardSize] = useState(3); // casillas por lado (por defecto 3)
  const [lineLength, setLineLength] = useState(3); // dimensión de línea (por defecto 3)
  const [acceptedTerms, setAcceptedTerms] = useState(false); // obligatorio para jugar ONLINE (el modo local no lo necesita)
  const [brujulaMaxTurnosAtras, setBrujulaMaxTurnosAtras] = useState(2);
  const [papaTurnosParaPasar, setPapaTurnosParaPasar] = useState(2);
  const [papaSegundosParaJugar, setPapaSegundosParaJugar] = useState(30);
  const [papaDanoExplosion, setPapaDanoExplosion] = useState(3);
  const [papaTurnosParaRepasar, setPapaTurnosParaRepasar] = useState(1);
  const [acelTurnoDeAparicion, setAcelTurnoDeAparicion] = useState(20);
  const [acelSegundosPorDano, setAcelSegundosPorDano] = useState(10);
  const [acelDanoPorTardanza, setAcelDanoPorTardanza] = useState(1);
  const [acelJugadoresParaActivar, setAcelJugadoresParaActivar] = useState(2);

  // Sistema de Shuffle: mano rotativa de habilidades. Y (el pool) es implícito
  // - es simplemente cuántas habilidades el creador activó arriba.
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const [teamsMode, setTeamsMode] = useState(false); // partida por equipos: dos bandos, el mismo color es el mismo bando
  const [eventsOn, setEventsOn] = useState<Set<BoardEventKind>>(new Set());
  const [eventCada, setEventCada] = useState<Record<BoardEventKind, number>>({ marea: 8, revuelta: 10, agujero: 12, lluvia: 10 });
  const [lluviaCura, setLluviaCura] = useState(1);
  const [handSize, setHandSize] = useState(2); // X
  const [noConsumeUsesPerTurn, setNoConsumeUsesPerTurn] = useState(1); // Z

  // Si ya iniciaste sesión, el campo de nombre arranca con el nombre de tu cuenta (puedes cambiarlo).
  const accountName = auth.state.phase === "ready" ? auth.state.me?.displayName : undefined;
  useEffect(() => {
    if (accountName) setName((current) => current || accountName);
  }, [accountName]);

  const trimmedName = name.trim();
  const canSubmit = trimmedName.length > 0 && !connecting && acceptedTerms && auth.canPlayOnline;

  const buildTimerConfig = (): TimerConfig => {
    if (timeMode === "none") return { mode: "none" };
    if (timeMode === "turn") return { mode: "turn", secondsPerTurn, onTimeout };
    return { mode: "life", secondsPerTurn, onTimeout, damageOnTimeout };
  };

  const buildLifeConfig = (): LifeConfig => ({ startingLife });

  const buildAbilitiesConfig = (): AbilitiesConfig => {
    const config: AbilitiesConfig = {};
    if (enabledAbilities.has("chicharron")) config.chicharron = { curacion: chicharronCuracion };
    if (enabledAbilities.has("goyslop")) config.goyslop = { curacion: goyslopCuracion, perdidaMaxima: goyslopPerdidaMaxima };
    if (enabledAbilities.has("balanza")) config.balanza = {};
    if (enabledAbilities.has("globo_pintura")) config.globo_pintura = { divergencia: globoDivergencia };
    if (enabledAbilities.has("reloj_roto")) config.reloj_roto = {};
    if (enabledAbilities.has("malversion_fondos")) config.malversion_fondos = {};
    if (enabledAbilities.has("postcognicion")) config.postcognicion = {};
    if (enabledAbilities.has("brujula_mal_imantada")) config.brujula_mal_imantada = { maxTurnosAtras: brujulaMaxTurnosAtras };
    if (enabledAbilities.has("acelerador_particulas"))
      config.acelerador_particulas = {
        turnoDeAparicion: acelTurnoDeAparicion,
        segundosPorDano: acelSegundosPorDano,
        danoPorTardanza: acelDanoPorTardanza,
        jugadoresParaActivar: acelJugadoresParaActivar,
      };
    if (enabledAbilities.has("papa_caliente"))
      config.papa_caliente = {
        turnosParaPasar: papaTurnosParaPasar,
        segundosParaJugar: papaSegundosParaJugar,
        danoExplosion: papaDanoExplosion,
        turnosParaRepasar: papaTurnosParaRepasar,
      };
    if (teamsMode && enabledAbilities.has("traicion")) config.traicion = {};
    return config;
  };

  const buildEventsConfig = (): EventsConfig => {
    const c: EventsConfig = {};
    if (eventsOn.has("marea")) c.marea = { cada: eventCada.marea };
    if (eventsOn.has("revuelta")) c.revuelta = { cada: eventCada.revuelta };
    if (eventsOn.has("agujero")) c.agujero = { cada: eventCada.agujero };
    if (eventsOn.has("lluvia")) c.lluvia = { cada: eventCada.lluvia, cura: lluviaCura };
    return c;
  };

  const buildShuffleConfig = (): ShuffleConfig | null => {
    if (!shuffleEnabled) return null;
    return { handSize, noConsumeUsesPerTurn };
  };

  const toggleAbility = (ability: AbilityId) => {
    setEnabledAbilities((prev) => {
      const next = new Set(prev);
      if (next.has(ability)) next.delete(ability);
      else next.add(ability);
      return next;
    });
  };

  const handleCreate = () => {
    onCreateRoom(trimmedName, {
      timerConfig: buildTimerConfig(),
      lifeConfig: buildLifeConfig(),
      abilitiesConfig: buildAbilitiesConfig(),
      shuffleConfig: buildShuffleConfig(),
      boardConfig: normalizeBoardConfig({ size: boardSize, lineLength, dimensions, fractalLevel }),
      teamsMode,
      eventsConfig: buildEventsConfig(),
    });
  };

  return (
    <div style={styles.overlay}>
      <Backdrop />
      <div style={styles.card} className="lobby-card">
        <Tesseract />
        <h1 style={styles.title}>michi súper-bidimensional</h1>
        <p style={styles.subtitle}>{t("Tres en raya en 3D y 4D")}</p>
        <Rule />

        <AuthBox auth={auth.state} onLogin={auth.login} onLogout={auth.logout} onRetry={auth.retry} />

        <label style={styles.label}>
          {t("Tu nombre")}
          <input
            style={styles.input}
            value={name}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
            placeholder={t("Ej: Ana")}
            maxLength={20}
            autoFocus
          />
        </label>

        <label style={styles.termsLabel}>
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setAcceptedTerms(e.target.checked)}
            style={styles.termsCheckbox}
          />
          <span>
            {tx(
              "Tengo al menos 14 años y acepto los {terms} y la {privacy}, incluido el registro del chat de la sala para moderación. (Solo para jugar online.)",
              {
                terms: (
                  <a href={legalHref(lang, "terms")} target="_blank" rel="noreferrer" style={styles.termsLink}>
                    {t("Términos de Servicio")}
                  </a>
                ),
                privacy: (
                  <a href={legalHref(lang, "privacy")} target="_blank" rel="noreferrer" style={styles.termsLink}>
                    {t("Política de Privacidad")}
                  </a>
                ),
              }
            )}
          </span>
        </label>

        {errorMessage && <div style={styles.error}>{errorMessage}</div>}

        {mode === "choose" && (
          <div style={styles.buttonColumn}>
            <button
              style={{ ...styles.primaryButton, opacity: canSubmit ? 1 : 0.5 }}
              disabled={!canSubmit}
              onClick={() => setMode("configure")}
            >
              {t("Crear sala nueva")}
            </button>
            <button
              style={{ ...styles.secondaryButton, opacity: trimmedName && acceptedTerms && auth.canPlayOnline ? 1 : 0.5 }}
              disabled={!trimmedName || !acceptedTerms || !auth.canPlayOnline}
              onClick={() => setMode("join")}
            >
              {t("Unirme con un código")}
            </button>
            <button style={styles.textButton} onClick={() => onPlayLocal(normalizeBoardConfig({ size: boardSize, lineLength, dimensions, fractalLevel }))}>
              {t("Jugar en este dispositivo (sin internet)")}
            </button>
            <button
              style={styles.textButton}
              onClick={() => {
                if (board !== "closed") return setBoard("closed");
                setBoard("loading");
                void fetchLeaderboard(10).then(setBoard);
              }}
            >
              {board === "closed" ? t("Ver clasificación") : t("Ocultar clasificación")}
            </button>
            {board !== "closed" && <Leaderboard rows={board} />}
          </div>
        )}

        {mode === "configure" && (
          <div style={styles.buttonColumn}>
            <div style={styles.sectionTitle}>{t("Tablero")}</div>
            <div style={styles.label}>
              {t("Categoría")}
              <div style={styles.presetRow}>
                {(["classic", "5d"] as const).map((cat) => {
                  const on = (cat === "5d") === (dimensions === 5);
                  return (
                    <button
                      key={cat}
                      type="button"
                      style={{ ...styles.presetButton, ...(on ? styles.presetButtonOn : {}) }}
                      aria-pressed={on}
                      onClick={() => {
                        if (on) return;
                        // Cada categoría arranca con sus propias reglas: el 5D, con el fractal puesto y línea de 3.
                        const next = cat === "5d" ? normalizeBoardConfig({ size: 3, lineLength: 3, dimensions: 5, fractalLevel: 1 }) : normalizeBoardConfig({ size: 3, lineLength: 3, dimensions: 3, fractalLevel: 0 });
                        setDimensions(next.dimensions);
                        setBoardSize(next.size);
                        setLineLength(next.lineLength);
                        setFractalLevel(next.fractalLevel);
                      }}
                    >
                      {cat === "5d" ? "5D" : t("Clásico")}
                    </button>
                  );
                })}
              </div>
            </div>
            {dimensions !== 5 && (
            <div style={styles.label}>
              {t("Dimensiones")}
              <div style={styles.presetRow}>
                {([3, 4] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    style={{ ...styles.presetButton, ...(dimensions === d ? styles.presetButtonOn : {}) }}
                    aria-pressed={dimensions === d}
                    onClick={() => {
                      // Un hipercubo crece muy rápido: al pasar a 4D el tamaño se recorta a su máximo (y la línea con él).
                      const next = normalizeBoardConfig({ size: boardSize, lineLength, dimensions: d, fractalLevel });
                      setDimensions(d);
                      setBoardSize(next.size);
                      setLineLength(next.lineLength);
                      setFractalLevel(next.fractalLevel); // el nivel 2 no existe en 4D: baja a 1
                    }}
                  >
                    {d}D
                  </button>
                ))}
              </div>
            </div>
            )}
            <div style={styles.label}>
              {t("Fractal")}
              <div style={styles.presetRow}>
                {([0, 1, 2] as const).map((level) => {
                  const unavailable = level === 2 && dimensions >= 4; // 5184 casillas en 4D y 59049 en 5D: demasiadas para dibujarlas
                  return (
                    <button
                      key={level}
                      type="button"
                      disabled={unavailable}
                      style={{ ...styles.presetButton, ...(fractalLevel === level ? styles.presetButtonOn : {}), opacity: unavailable ? 0.4 : 1 }}
                      aria-pressed={fractalLevel === level}
                      onClick={() => {
                        const next = normalizeBoardConfig({ size: boardSize, lineLength, dimensions, fractalLevel: level });
                        setFractalLevel(next.fractalLevel);
                        setBoardSize(next.size); // en un fractal el tamaño lo manda el nivel (3 o 9)
                        setLineLength(next.lineLength);
                      }}
                    >
                      {level === 0 ? t("Sin fractal") : t("Nivel {n}", { n: level })}
                    </button>
                  );
                })}
              </div>
            </div>
            <label style={styles.label}>
              {t("Dimensión del cubo")}
              <input
                style={styles.input}
                type="number"
                min={dimensions === 5 ? MIN_BOARD_SIZE_5D : MIN_BOARD_SIZE}
                max={maxBoardSize(dimensions)}
                disabled={fractalLevel > 0}
                value={boardSize}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  // Al cambiar el cubo, la línea se recorta si ya no cabe (nunca puede ser mayor que el cubo).
                  const next = normalizeBoardConfig({ size: parseInt(e.target.value, 10), lineLength, dimensions });
                  setBoardSize(next.size);
                  setLineLength(next.lineLength);
                }}
              />
            </label>
            <label style={styles.label}>
              {t("Dimensión de línea")}
              <input
                style={styles.input}
                type="number"
                min={dimensions === 5 ? MIN_LINE_LENGTH_5D : MIN_LINE_LENGTH}
                max={boardSize}
                value={lineLength}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setLineLength(normalizeBoardConfig({ size: boardSize, lineLength: parseInt(e.target.value, 10), dimensions }).lineLength)
                }
              />
            </label>
            <div style={styles.hint}>
              {fractalLevel > 0
                ? t("Esponja fractal de nivel {level}: {cells} casillas jugables en una rejilla de {grid}. Dimensión fractal aproximada: {dim}. Una línea solo vale si no pasa por ningún hueco.", {
                    level: fractalLevel,
                    cells: fractalCellsPerLevel(dimensions) ** fractalLevel,
                    grid: Array(dimensions).fill(boardSize).join("×"),
                    dim: fractalDimension(dimensions).toFixed(2),
                  })
                : dimensions === 5
                ? t("5D de {size} por lado: {cells} casillas. Gana quien junte {line} en línea recta.", { size: boardSize, cells: boardSize ** 5, line: lineLength })
                : dimensions === 4
                ? t("Hipercubo de {size}×{size}×{size}×{size}: {cells} casillas, repartidas en {size} cubos. Gana quien junte {line} en línea recta, también de un cubo a otro.", {
                    size: boardSize,
                    cells: boardSize ** 4,
                    line: lineLength,
                  })
                : t("Cubo de {size}×{size}×{size}: {cells} casillas. Gana quien junte {line} en línea recta.", {
                    size: boardSize,
                    cells: boardSize ** 3,
                    line: lineLength,
                  })}{" "}
              {fractalLevel === 0 && t("Mínimo {min}, máximo {max}. La línea no puede ser mayor que el cubo.", { min: MIN_BOARD_SIZE, max: maxBoardSize(dimensions) })}
            </div>

            <div style={styles.sectionTitle}>{t("Equipos")}</div>
            <label style={styles.abilityCheckboxRow}>
              <input
                type="checkbox"
                checked={teamsMode}
                onChange={() => {
                  setTeamsMode((v) => !v);
                  setEnabledAbilities((prev) => {
                    const next = new Set(prev);
                    next.delete("traicion"); // la Traición solo existe por equipos
                    return next;
                  });
                }}
              />
              {t("Jugar por equipos (el mismo color es el mismo bando)")}
            </label>

            <div style={styles.sectionTitle}>{t("Eventos del tablero")}</div>
            <div style={styles.abilityList}>
              {EVENT_ORDER.map((kind) => (
                <div key={kind}>
                  <label style={styles.abilityCheckboxRow}>
                    <input
                      type="checkbox"
                      checked={eventsOn.has(kind)}
                      onChange={() =>
                        setEventsOn((prev) => {
                          const next = new Set(prev);
                          if (next.has(kind)) next.delete(kind);
                          else next.add(kind);
                          return next;
                        })
                      }
                    />
                    <span>{kind === "marea" ? t("Marea") : kind === "revuelta" ? t("Revuelta") : kind === "agujero" ? t("Agujero") : t("Lluvia")}</span>
                  </label>
                  {eventsOn.has(kind) && (
                    <>
                      <label style={styles.label}>
                        {t("Cada cuántas jugadas")}
                        <input
                          style={styles.input}
                          type="number"
                          min={3}
                          max={60}
                          value={eventCada[kind]}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => {
                            const parsed = parseInt(e.target.value, 10);
                            setEventCada((prev) => ({ ...prev, [kind]: Number.isFinite(parsed) ? parsed : 8 }));
                          }}
                        />
                      </label>
                      {kind === "lluvia" && (
                        <label style={styles.label}>
                          {t("Vida que devuelve")}
                          <input
                            style={styles.input}
                            type="number"
                            min={1}
                            max={3}
                            value={lluviaCura}
                            onChange={(e: ChangeEvent<HTMLInputElement>) => {
                              const parsed = parseInt(e.target.value, 10);
                              setLluviaCura(Number.isFinite(parsed) ? parsed : 1);
                            }}
                          />
                        </label>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>

            <div style={styles.sectionTitle}>{t("Vida")}</div>
            <label style={styles.label}>
              {t("Vida inicial de cada jugador")}
              <input
                style={styles.input}
                type="number"
                min={1}
                max={999}
                value={startingLife}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const parsed = parseInt(e.target.value, 10);
                  setStartingLife(Number.isFinite(parsed) ? parsed : 10);
                }}
              />
            </label>

            <div style={styles.sectionTitle}>{t("Tiempo por turno")}</div>
            <label style={styles.label}>
              <select
                style={styles.input}
                value={timeMode}
                onChange={(e: ChangeEvent<HTMLSelectElement>) => setTimeMode(e.target.value as TimerConfig["mode"])}
              >
                <option value="none">{t("Sin límite")}</option>
                <option value="turn">{t("Con límite: pierde el turno")}</option>
                <option value="life">{t("Con límite: pierde vida")}</option>
              </select>
            </label>

            {timeMode !== "none" && (
              <>
                <label style={styles.label}>
                  {t("Segundos por turno")}
                  <input
                    style={styles.input}
                    type="number"
                    min={5}
                    max={300}
                    value={secondsPerTurn}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setSecondsPerTurn(Number.isFinite(parsed) ? parsed : 20);
                    }}
                  />
                </label>

                <label style={styles.label}>
                  {t("Al vencer el tiempo")}
                  <select
                    style={styles.input}
                    value={onTimeout}
                    onChange={(e: ChangeEvent<HTMLSelectElement>) => setOnTimeout(e.target.value as TimeoutAction)}
                  >
                    <option value="skip_turn">{t("Se omite el turno")}</option>
                    <option value="random_move">{t("Se juega al azar")}</option>
                  </select>
                </label>
              </>
            )}

            {timeMode === "life" && (
              <label style={styles.label}>
                {t("Daño al vencer el tiempo")}
                <input
                  style={styles.input}
                  type="number"
                  min={1}
                  max={999}
                  value={damageOnTimeout}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    const parsed = parseInt(e.target.value, 10);
                    setDamageOnTimeout(Number.isFinite(parsed) ? parsed : 1);
                  }}
                />
              </label>
            )}

            <div style={styles.sectionTitle}>{t("Habilidades")}</div>
            <div style={styles.presetRow}>
              <span style={styles.presetLabel}>{t("Preajustes")}</span>
              {[
                { label: t("Ninguna"), pick: () => PRESET_ABILITIES.ninguna },
                { label: t("Tranquilo"), pick: () => PRESET_ABILITIES.tranquilo },
                { label: t("Solo vida"), pick: () => PRESET_ABILITIES.solo_vida },
                { label: t("Estrategia"), pick: () => PRESET_ABILITIES.estrategia },
                { label: t("Sabotaje"), pick: () => PRESET_ABILITIES.sabotaje },
                { label: t("Presión"), pick: () => PRESET_ABILITIES.presion },
                { label: t("Bromas"), pick: () => PRESET_ABILITIES.bromas },
                { label: t("Sorpresa"), pick: () => randomAbilities(AVAILABLE_ABILITIES) },
                { label: t("Caos"), pick: () => AVAILABLE_ABILITIES },
              ].map((preset) => (
                <button key={preset.label} type="button" style={styles.presetButton} onClick={() => setEnabledAbilities(new Set(preset.pick()))}>
                  {preset.label}
                </button>
              ))}
            </div>
            <div style={styles.abilityList}>
              {AVAILABLE_ABILITIES.map((ability) => (
                <label key={ability} style={styles.abilityCheckboxRow}>
                  <input
                    type="checkbox"
                    checked={enabledAbilities.has(ability)}
                    onChange={() => toggleAbility(ability)}
                  />
                  <span>
                    {t(ABILITY_LABELS[ability])}
                    <span style={styles.abilityInfo}>{t(ABILITY_INFO[ability])}</span>
                  </span>
                </label>
              ))}
              {teamsMode && (
                <label style={styles.abilityCheckboxRow}>
                  <input type="checkbox" checked={enabledAbilities.has("traicion")} onChange={() => toggleAbility("traicion")} />
                  <span>
                    {t(ABILITY_LABELS.traicion)}
                    <span style={styles.abilityInfo}>{t(ABILITY_INFO.traicion)}</span>
                  </span>
                </label>
              )}
            </div>

            {enabledAbilities.has("chicharron") && (
              <label style={styles.label}>
                {t("Chicharrón: vida que cura")}
                <input
                  style={styles.input}
                  type="number"
                  min={1}
                  max={999}
                  value={chicharronCuracion}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    const parsed = parseInt(e.target.value, 10);
                    setChicharronCuracion(Number.isFinite(parsed) ? parsed : 3);
                  }}
                />
              </label>
            )}

            {enabledAbilities.has("goyslop") && (
              <>
                <label style={styles.label}>
                  {t("Goyslop: vida que cura")}
                  <input
                    style={styles.input}
                    type="number"
                    min={1}
                    max={999}
                    value={goyslopCuracion}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setGoyslopCuracion(Number.isFinite(parsed) ? parsed : 4);
                    }}
                  />
                </label>
                <label style={styles.label}>
                  {t("Goyslop: vida máxima que pierde")}
                  <input
                    style={styles.input}
                    type="number"
                    min={1}
                    max={999}
                    value={goyslopPerdidaMaxima}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setGoyslopPerdidaMaxima(Number.isFinite(parsed) ? parsed : 2);
                    }}
                  />
                </label>
              </>
            )}

            {enabledAbilities.has("globo_pintura") && (
              <label style={styles.label}>
                {t("Globo de Pintura: divergencia")}
                <input
                  style={styles.input}
                  type="number"
                  min={1}
                  max={999}
                  value={globoDivergencia}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    const parsed = parseInt(e.target.value, 10);
                    setGloboDivergencia(Number.isFinite(parsed) ? parsed : 5);
                  }}
                />
              </label>
            )}

            {enabledAbilities.has("brujula_mal_imantada") && (
              <>
                <label style={styles.label}>
                  {t("Brújula Mal Imantada: máximo de turnos atrás")}
                  <input
                    style={styles.input}
                    type="number"
                    min={1}
                    max={99}
                    value={brujulaMaxTurnosAtras}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setBrujulaMaxTurnosAtras(Number.isFinite(parsed) ? parsed : 2);
                    }}
                  />
                </label>
              </>
            )}

            {enabledAbilities.has("papa_caliente") && (
              <>
                <label style={styles.label}>
                  {t("Papa Caliente: turnos para pasarla")}
                  <input
                    style={styles.input}
                    type="number"
                    min={0}
                    max={99}
                    value={papaTurnosParaPasar}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setPapaTurnosParaPasar(Number.isFinite(parsed) ? parsed : 2);
                    }}
                  />
                </label>
                <label style={styles.label}>
                  {t("Papa Caliente: turnos para repasarla (si ya fue pasada)")}
                  <input
                    style={styles.input}
                    type="number"
                    min={0}
                    max={99}
                    value={papaTurnosParaRepasar}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setPapaTurnosParaRepasar(Number.isFinite(parsed) ? parsed : 1);
                    }}
                  />
                </label>
                <label style={styles.label}>
                  {t("Papa Caliente: daño de la explosión")}
                  <input
                    style={styles.input}
                    type="number"
                    min={1}
                    max={999}
                    value={papaDanoExplosion}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setPapaDanoExplosion(Number.isFinite(parsed) ? parsed : 3);
                    }}
                  />
                </label>
                <label style={styles.label}>
                  {t("Papa Caliente: segundos para jugar")}
                  <input
                    style={styles.input}
                    type="number"
                    min={1}
                    max={999}
                    value={papaSegundosParaJugar}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setPapaSegundosParaJugar(Number.isFinite(parsed) ? parsed : 30);
                    }}
                  />
                </label>
              </>
            )}

            {enabledAbilities.has("acelerador_particulas") && (
              <>
                <label style={styles.label}>
                  {t("Acelerador: turno de aparición (turnos jugados)")}
                  <input
                    style={styles.input}
                    type="number"
                    min={0}
                    max={999}
                    value={acelTurnoDeAparicion}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setAcelTurnoDeAparicion(Number.isFinite(parsed) ? parsed : 20);
                    }}
                  />
                </label>
                <label style={styles.label}>
                  {t("Acelerador: jugadores para activarlo")}
                  <input
                    style={styles.input}
                    type="number"
                    min={1}
                    max={4}
                    value={acelJugadoresParaActivar}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setAcelJugadoresParaActivar(Number.isFinite(parsed) ? parsed : 2);
                    }}
                  />
                </label>
                <label style={styles.label}>
                  {t("Acelerador: segundos por tick de daño")}
                  <input
                    style={styles.input}
                    type="number"
                    min={1}
                    max={999}
                    value={acelSegundosPorDano}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setAcelSegundosPorDano(Number.isFinite(parsed) ? parsed : 10);
                    }}
                  />
                </label>
                <label style={styles.label}>
                  {t("Acelerador: daño por tick")}
                  <input
                    style={styles.input}
                    type="number"
                    min={1}
                    max={999}
                    value={acelDanoPorTardanza}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setAcelDanoPorTardanza(Number.isFinite(parsed) ? parsed : 1);
                    }}
                  />
                </label>
              </>
            )}

            <div style={styles.sectionTitle}>{t("Shuffle (mano rotativa)")}</div>
            <label style={styles.abilityCheckboxRow}>
              <input
                type="checkbox"
                checked={shuffleEnabled}
                onChange={() => setShuffleEnabled((prev) => !prev)}
              />
              {t("Activar Shuffle")}
            </label>

            {shuffleEnabled && (
              <>
                <p style={styles.hint}>
                  {t("Cada jugador ve solo algunas de las habilidades activadas arriba a la vez; la mano rota al empezar cada turno tuyo.")}
                </p>
                <label style={styles.label}>
                  {t("Tamaño de la mano (cuántas habilidades ves a la vez)")}
                  <input
                    style={styles.input}
                    type="number"
                    min={1}
                    max={enabledAbilities.size || 1}
                    value={handSize}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setHandSize(Number.isFinite(parsed) ? parsed : 2);
                    }}
                  />
                </label>
                {enabledAbilities.size > 0 && handSize > enabledAbilities.size && (
                  <p style={styles.hint}>
                    {t(
                    enabledAbilities.size === 1
                      ? "Tienes {n} habilidad activada, la mano incluirá todas, no {hand}."
                      : "Tienes {n} habilidades activadas, la mano incluirá todas, no {hand}.",
                    { n: enabledAbilities.size, hand: handSize }
                  )}
                  </p>
                )}
                <label style={styles.label}>
                  {t("Usos sin consumir turno, por turno")}
                  <input
                    style={styles.input}
                    type="number"
                    min={0}
                    max={20}
                    value={noConsumeUsesPerTurn}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const parsed = parseInt(e.target.value, 10);
                      setNoConsumeUsesPerTurn(Number.isFinite(parsed) ? parsed : 1);
                    }}
                  />
                </label>
                <p style={styles.hint}>
                  {t("Chicharrón, Balanza, Brújula, Papa Caliente y Acelerador siempre consumen el turno completo, sin importar este número.")}
                </p>
              </>
            )}

            <button
              style={{ ...styles.primaryButton, opacity: canSubmit ? 1 : 0.5 }}
              disabled={!canSubmit}
              onClick={handleCreate}
            >
              {connecting ? t("Conectando...") : t("Crear sala")}
            </button>
            <button style={styles.textButton} onClick={() => setMode("choose")}>
              {t("Volver")}
            </button>
          </div>
        )}

        {mode === "join" && (
          <div style={styles.buttonColumn}>
            <label style={styles.label}>
              {t("Código de sala")}
              <input
                style={{ ...styles.input, textTransform: "uppercase", letterSpacing: 4, textAlign: "center" }}
                value={roomCodeInput}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setRoomCodeInput(e.target.value.toUpperCase())}
                placeholder="ABCD"
                maxLength={4}
              />
            </label>
            <button
              style={{ ...styles.primaryButton, opacity: canSubmit && roomCodeInput.length === 4 ? 1 : 0.5 }}
              disabled={!canSubmit || roomCodeInput.length !== 4}
              onClick={() => onJoinRoom(roomCodeInput, trimmedName)}
            >
              {connecting ? t("Conectando...") : t("Unirme")}
            </button>
            <button style={styles.textButton} onClick={() => setMode("choose")}>
              {t("Volver")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  presetRow: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 8 },
  presetLabel: { fontSize: 12, color: "var(--muted)", marginRight: 2 },
  presetButtonOn: { background: "var(--surface3)", borderColor: "var(--accent)" },
  presetButton: {
    padding: "4px 10px",
    borderRadius: 2,
    border: "1px solid var(--line)",
    background: "var(--surface)",
    color: "var(--text2)",
    fontSize: 12,
    cursor: "pointer",
  },
  abilityInfo: {
    display: "block",
    fontSize: 12,
    color: "var(--muted)",
    marginTop: 2,
  },
  termsLabel: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    fontSize: 12,
    lineHeight: 1.4,
    color: "var(--text2)",
    margin: "4px 0 12px",
    cursor: "pointer",
  },
  termsCheckbox: {
    marginTop: 2,
    flexShrink: 0,
  },
  termsLink: {
    color: "var(--accent)",
  },
  overlay: {
    position: "absolute",
    inset: 0,
    display: "flex",
    // Con "center" aquí, si la tarjeta era más alta que la pantalla se cortaba por arriba y no había forma de
    // llegar. Con "flex-start" + margin auto en la tarjeta: centrada si cabe, con scroll normal si no.
    alignItems: "flex-start",
    justifyContent: "center",
    background: "rgba(10, 8, 6, 0.85)",
    fontFamily: "var(--font-body)",
    zIndex: 10,
    overflowY: "auto",
    overscrollBehavior: "contain",
    WebkitOverflowScrolling: "touch",
    padding: "24px 16px",
  },
  card: {
    margin: "auto",
    maxWidth: "100%",
    flexShrink: 0, // que no se aplaste para caber: que crezca y se pueda hacer scroll
    ...FRAME,
    padding: "32px 28px",
    width: 380,
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  title: {
    color: "var(--text)",
    fontFamily: "var(--font-display)",
    fontWeight: 700,
    letterSpacing: 0.5,
    fontSize: 28,
    margin: 0,
    textAlign: "center",
  },
  subtitle: {
    color: "var(--muted)",
    fontSize: 14,
    margin: 0,
    textAlign: "center",
    marginTop: -12,
  },
  label: {
    color: "var(--text2)",
    fontSize: 13,
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  sectionTitle: {
    color: "var(--muted)",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
    fontWeight: 500,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    marginTop: 8,
    borderTop: "1px solid var(--line)",
    paddingTop: 10,
  },
  input: {
    background: "var(--bg)",
    border: "1px solid var(--line2)",
    borderRadius: 3,
    padding: "10px 12px",
    color: "var(--text)",
    fontSize: 15,
    outline: "none",
  },
  abilityList: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  abilityCheckboxRow: {
    color: "var(--text)",
    fontSize: 14,
    display: "flex",
    alignItems: "center",
    gap: 8,
    cursor: "pointer",
  },
  hint: {
    color: "var(--muted)",
    fontSize: 12,
    lineHeight: 1.4,
    margin: 0,
  },
  buttonColumn: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
    marginTop: 4,
  },
  primaryButton: {
    background: "var(--accent)",
    color: "var(--on-accent)",
    border: "none",
    borderRadius: 3,
    padding: "12px 16px",
    fontSize: 15,
    fontWeight: 600,
    cursor: "pointer",
  },
  secondaryButton: {
    background: "transparent",
    color: "var(--text)",
    border: "1px solid var(--line2)",
    borderRadius: 3,
    padding: "12px 16px",
    fontSize: 15,
    cursor: "pointer",
  },
  textButton: {
    background: "transparent",
    color: "var(--muted)",
    border: "none",
    padding: "6px",
    fontSize: 13,
    cursor: "pointer",
    textDecoration: "underline",
  },
  error: {
    background: "var(--danger-wash)",
    border: "1px solid var(--danger)",
    borderRadius: 3,
    padding: "8px 12px",
    color: "var(--danger-soft)",
    fontSize: 13,
  },
};
