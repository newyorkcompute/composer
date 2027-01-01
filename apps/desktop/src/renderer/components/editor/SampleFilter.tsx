"use client";

import { ListFilter, X } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@composer/ui/components/menu";

import {
  SAMPLE_LIBRARY_INSTRUMENT_TAGS,
  type SampleLibraryInstrumentTag,
  type SampleLibraryKind,
} from "../../../shared/sample-library";

type KindFilter = "all" | "generated" | SampleLibraryKind;
type InstrumentFilter = SampleLibraryInstrumentTag | "All";

export interface SampleFilter {
  kind: KindFilter;
  instrument: InstrumentFilter;
}

export const NO_FILTER: SampleFilter = { kind: "all", instrument: "All" };

const KINDS: readonly { value: KindFilter; label: string }[] = [
  { value: "all", label: "All sounds" },
  { value: "generated", label: "Generated" },
  { value: "loop", label: "Loops" },
  { value: "one-shot", label: "One-shots" },
];

const INSTRUMENTS: readonly { value: InstrumentFilter; label: string }[] = [
  { value: "All", label: "Any instrument" },
  ...SAMPLE_LIBRARY_INSTRUMENT_TAGS.map((tag) => ({ value: tag, label: tag })),
];

/** The parts of the filter that are on, each with the filter that is left without it. */
export function activeFilters(filter: SampleFilter): { label: string; without: SampleFilter }[] {
  const kind = KINDS.find(({ value }) => value === filter.kind);
  return [
    ...(kind && kind.value !== "all"
      ? [{ label: kind.label, without: { ...filter, kind: NO_FILTER.kind } }]
      : []),
    ...(filter.instrument !== "All"
      ? [{ label: filter.instrument, without: { ...filter, instrument: NO_FILTER.instrument } }]
      : []),
  ];
}

export function FilterMenu({
  filter,
  onFilterChange,
}: {
  filter: SampleFilter;
  onFilterChange: (filter: SampleFilter) => void;
}) {
  const active = activeFilters(filter).map(({ label }) => label);
  return (
    <Menu>
      <span className="editor-browser-filter">
        <MenuTrigger
          variant={active.length > 0 ? "secondary" : "quiet"}
          size="icon-sm"
          aria-label={["Filter samples", ...active].join(", ")}
          title="Filter samples"
        >
          <ListFilter size={14} aria-hidden />
        </MenuTrigger>
      </span>
      <MenuContent align="end">
        <MenuRadioGroup
          aria-label="Kind"
          value={filter.kind}
          onValueChange={(next) => {
            const kind = KINDS.find(({ value }) => value === next)?.value;
            if (kind) onFilterChange({ ...filter, kind });
          }}
        >
          {KINDS.map(({ value, label }) => (
            <MenuRadioItem key={value} value={value} compact closeOnSelect>
              {label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuRadioGroup
          aria-label="Instrument"
          value={filter.instrument}
          onValueChange={(next) => {
            const instrument = INSTRUMENTS.find(({ value }) => value === next)?.value;
            if (instrument) onFilterChange({ ...filter, instrument });
          }}
        >
          {INSTRUMENTS.map(({ value, label }) => (
            <MenuRadioItem key={value} value={value} compact closeOnSelect>
              {label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** What the filter menu is set to, and how many samples that leaves. */
export function ActiveFilters({
  filter,
  onFilterChange,
  count,
  total,
}: {
  filter: SampleFilter;
  onFilterChange: (filter: SampleFilter) => void;
  count: number;
  total: number;
}) {
  const active = activeFilters(filter);
  if (active.length === 0) return null;
  return (
    <div className="editor-browser-filters">
      {active.map(({ label, without }) => (
        <Button
          key={label}
          type="button"
          variant="secondary"
          size="xs"
          aria-label={`${label}, remove filter`}
          onClick={() => onFilterChange(without)}
        >
          {label}
          <X aria-hidden />
        </Button>
      ))}
      <span className="editor-browser-row-detail" role="status">
        {count.toLocaleString()} of {total.toLocaleString()}
      </span>
    </div>
  );
}
