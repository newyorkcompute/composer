"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { EQ_BANDS, eqResponseDb } from "@/lib/audio/eq-bands";
import { hzToPosition, positionToHz } from "@/lib/editor/hz-scale";
import { formatTrackInsertParamValue } from "@composer/desktop/shared/track-insert-format";
import { cn } from "@/lib/utils";
import {
  TRACK_INSERT_PARAM_SPECS,
  type TrackInsertOf,
  type TrackInsertParams,
} from "@composer/desktop/shared/track-inserts";
import { DeviceParamSlider } from "./DeviceParamSlider";
import { EqSpectrum } from "./EqSpectrum";

/** A little more than a band can reach, so its point stays inside the plot. */
const PLOT_DB = 15;
const CURVE_STEPS = 160;
const HZ_LINES = [50, 100, 200, 500, 1000, 2000, 5000, 10_000];
const HZ_LABELS: Record<number, string> = { 100: "100", 1000: "1k", 10_000: "10k" };
const DB_LINES = [-12, -6, 0, 6, 12];
const KEY_DB_STEP = 0.5;
const KEY_HZ_RATIO = 2 ** (1 / 12);

const Q_SPEC = TRACK_INSERT_PARAM_SPECS.eq.find(({ name }) => name === "lowMidQ")!;
const Q_RATIO = Q_SPEC.max / Q_SPEC.min;

const dbToY = (db: number) => 50 - (db / PLOT_DB) * 50;
const yToDb = (y: number) => ((50 - y) / 50) * PLOT_DB;

/** Wide on the right, so the slider moves the way its name reads. */
const qToWidth = (q: number) => 1 - Math.log(q / Q_SPEC.min) / Math.log(Q_RATIO);
const widthToQ = (width: number) => Q_SPEC.min * Q_RATIO ** (1 - width);

const hzText = (hz: number) => formatTrackInsertParamValue({ unit: "Hz", min: 20 }, hz);
const dbText = (db: number) => formatTrackInsertParamValue({ unit: "dB", min: -PLOT_DB }, db);

function curvePath(insert: TrackInsertOf<"eq">): string {
  const points = Array.from({ length: CURVE_STEPS + 1 }, (_, step) => {
    const x = (step / CURVE_STEPS) * 100;
    const y = Math.min(99, Math.max(1, dbToY(eqResponseDb(insert, positionToHz(x)))));
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  });
  return `M${points.join("L")}`;
}

export function EqEditor({
  channelId,
  insert,
  disabled,
  automateButton,
  onBegin,
  onPreview,
  onCommit,
  onCancel,
}: {
  channelId: string;
  insert: TrackInsertOf<"eq">;
  disabled: boolean;
  automateButton: (param: keyof TrackInsertParams<"eq">) => ReactNode;
  onBegin: () => void;
  onPreview: (change: Partial<TrackInsertParams<"eq">>) => void;
  onCommit: (change?: Partial<TrackInsertParams<"eq">>) => void;
  onCancel: () => void;
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  /** The pointer's distance from the middle of the point it holds, in percent of the plot. */
  const gripRef = useRef<{ x: number; y: number } | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selected = EQ_BANDS[selectedIndex];
  const curve = curvePath(insert);

  const plotPosition = (event: PointerEvent) => {
    const { left, top, width, height } = plotRef.current!.getBoundingClientRect();
    return {
      x: ((event.clientX - left) / width) * 100,
      y: ((event.clientY - top) / height) * 100,
    };
  };

  const endDrag = () => {
    gripRef.current = null;
    onCommit();
  };

  return (
    <div className="editor-eq">
      <div ref={plotRef} className="editor-eq-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {HZ_LINES.map((hz) => (
            <line key={hz} x1={hzToPosition(hz)} x2={hzToPosition(hz)} y1={0} y2={100} />
          ))}
          {DB_LINES.map((db) => (
            <line
              key={db}
              className={db === 0 ? "is-zero" : undefined}
              x1={0}
              x2={100}
              y1={dbToY(db)}
              y2={dbToY(db)}
            />
          ))}
          <EqSpectrum channelId={channelId} insertId={insert.id} />
          <path className="editor-eq-area" d={`${curve}L100 50L0 50Z`} />
          <path className="editor-eq-curve" d={curve} />
        </svg>
        {HZ_LINES.filter((hz) => hz in HZ_LABELS).map((hz) => (
          <span
            key={hz}
            className="editor-eq-hz-label"
            style={{ "--eq-x": `${hzToPosition(hz)}%` }}
            aria-hidden
          >
            {HZ_LABELS[hz]}
          </span>
        ))}
        {[12, -12].map((db) => (
          <span
            key={db}
            className="editor-eq-db-label"
            style={{ "--eq-y": `${dbToY(db)}%` }}
            aria-hidden
          >
            {dbText(db)}
          </span>
        ))}
        {EQ_BANDS.map((band, index) => {
          const hz = insert[band.hz];
          const db = insert[band.db];
          const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
              onCancel();
              return;
            }
            const change = {
              ArrowUp: { [band.db]: db + KEY_DB_STEP },
              ArrowDown: { [band.db]: db - KEY_DB_STEP },
              ArrowRight: { [band.hz]: hz * KEY_HZ_RATIO },
              ArrowLeft: { [band.hz]: hz / KEY_HZ_RATIO },
            }[event.key];
            if (!change) return;
            event.preventDefault();
            event.stopPropagation();
            onCommit(change);
          };
          return (
            // eslint-disable-next-line no-restricted-syntax -- dragged on the EQ curve
            <button
              key={band.hz}
              type="button"
              className={cn("editor-eq-point", index === selectedIndex && "is-selected")}
              style={{ "--eq-x": `${hzToPosition(hz)}%`, "--eq-y": `${dbToY(db)}%` }}
              disabled={disabled}
              aria-label={`${band.label}, band ${index + 1}, ${hzText(hz)}, ${dbText(db)}`}
              title="Drag to shape · double-click for 0 dB · arrow keys to nudge"
              onFocus={() => setSelectedIndex(index)}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                const { x, y } = plotPosition(event);
                gripRef.current = { x: x - hzToPosition(hz), y: y - dbToY(db) };
                setSelectedIndex(index);
                onBegin();
              }}
              onPointerMove={(event) => {
                const grip = gripRef.current;
                if (!grip) return;
                const { x, y } = plotPosition(event);
                onPreview({
                  [band.hz]: Math.round(positionToHz(x - grip.x)),
                  [band.db]: Math.round(yToDb(y - grip.y) * 10) / 10,
                });
              }}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onDoubleClick={() => onCommit({ [band.db]: 0 })}
              onKeyDown={handleKeyDown}
            >
              {index + 1}
            </button>
          );
        })}
      </div>
      <div className="editor-eq-readout">
        <strong>{selected.label}</strong>
        <span className="editor-eq-value">
          <span className="editor-device-value">{hzText(insert[selected.hz])}</span>
          {automateButton(selected.hz)}
        </span>
        <span className="editor-eq-value">
          <span className="editor-device-value">{dbText(insert[selected.db])}</span>
          {automateButton(selected.db)}
        </span>
        {selected.q ? (
          <DeviceParamSlider
            label="Width"
            text={`Q ${insert[selected.q].toFixed(1)}`}
            value={qToWidth(insert[selected.q])}
            min={0}
            max={1}
            step={0.01}
            disabled={disabled}
            action={automateButton(selected.q)}
            onBegin={onBegin}
            onPreview={(width) => selected.q && onPreview({ [selected.q]: widthToQ(width) })}
            onCommit={() => onCommit()}
            onCancel={onCancel}
          />
        ) : null}
      </div>
    </div>
  );
}
