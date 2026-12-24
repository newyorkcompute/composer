"use client";

import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  Select as UiSelect,
  SelectContent as UiSelectContent,
  SelectGroup as UiSelectGroup,
  SelectGroupLabel as UiSelectGroupLabel,
  SelectItem as UiSelectItem,
  SelectItemIndicator as UiSelectItemIndicator,
  SelectTrigger as UiSelectTrigger,
  SelectValue as UiSelectValue,
  type ListData,
} from "@ui-sdk/react/select";

import { cn } from "@/lib/utils";

interface SelectFieldChangeEvent {
  target: { value: string };
  currentTarget: { value: string };
}

interface ParsedOption {
  kind: "option";
  value: string;
  label: string;
  disabled?: boolean;
}

interface ParsedGroup {
  kind: "group";
  label: string;
  options: ParsedOption[];
}

type ParsedEntry = ParsedOption | ParsedGroup;

function extractNodeText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).join("");
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return "";
}

function parseOptionElement(
  element: React.ReactElement<React.OptionHTMLAttributes<HTMLOptionElement>>,
  groupDisabled = false,
): ParsedOption {
  const label =
    element.props.label ?? extractNodeText(element.props.children).trim();
  const value =
    element.props.value !== undefined ? String(element.props.value) : label;
  return {
    kind: "option",
    value,
    label,
    disabled: groupDisabled || Boolean(element.props.disabled),
  };
}

function parseSelectChildren(
  children: React.ReactNode,
  groupDisabled = false,
): ParsedEntry[] {
  const entries: ParsedEntry[] = [];
  for (const child of React.Children.toArray(children)) {
    if (!React.isValidElement(child)) continue;
    if (child.type === React.Fragment) {
      const fragmentProps = child.props as { children?: React.ReactNode };
      entries.push(
        ...parseSelectChildren(fragmentProps.children, groupDisabled),
      );
      continue;
    }
    if (child.type === "option") {
      entries.push(
        parseOptionElement(
          child as React.ReactElement<
            React.OptionHTMLAttributes<HTMLOptionElement>
          >,
          groupDisabled,
        ),
      );
      continue;
    }
    if (child.type === "optgroup") {
      const groupProps = child.props as React.OptgroupHTMLAttributes<HTMLOptGroupElement>;
      const nested = parseSelectChildren(
        groupProps.children,
        groupDisabled || Boolean(groupProps.disabled),
      );
      const options = nested.filter(
        (entry): entry is ParsedOption => entry.kind === "option",
      );
      entries.push({
        kind: "group",
        label: groupProps.label ?? "",
        options,
      });
    }
  }
  return entries;
}

function toListData(entries: readonly ParsedEntry[]): ListData<string> {
  return entries.map((entry) => {
    if (entry.kind === "option") {
      return {
        value: entry.value,
        label: entry.label,
        disabled: entry.disabled || undefined,
      };
    }
    return {
      type: "group" as const,
      label: entry.label,
      items: entry.options.map((option) => ({
        value: option.value,
        label: option.label,
        disabled: option.disabled || undefined,
      })),
    };
  });
}

function SelectFieldOptionItem({ option }: { option: ParsedOption }) {
  return (
    <UiSelectItem
      value={option.value}
      label={option.label}
      disabled={option.disabled}
      className="flex w-full cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] font-medium outline-none select-none transition-colors data-selected:bg-secondary data-selected:text-secondary-foreground data-highlighted:bg-muted data-highlighted:text-foreground data-disabled:opacity-50"
    >
      <span className="min-w-0 flex-1 truncate">{option.label}</span>
      <UiSelectItemIndicator className="ml-auto inline-flex shrink-0 items-center">
        <Check size={12} aria-hidden />
      </UiSelectItemIndicator>
    </UiSelectItem>
  );
}

interface SelectFieldProps {
  id?: string;
  name?: string;
  form?: string;
  className?: string;
  /** Null shows the placeholder. */
  value?: string | number | readonly string[] | null;
  defaultValue?: string | number | readonly string[];
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  autoComplete?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  title?: string;
  onChange?: (event: SelectFieldChangeEvent) => void;
  onValueChange?: (value: string) => void;
  onClick?: React.MouseEventHandler<HTMLElement>;
  onPointerDown?: React.PointerEventHandler<HTMLElement>;
  onDoubleClick?: React.MouseEventHandler<HTMLElement>;
  children?: React.ReactNode;
}

function normalizeSelectValue(
  raw: string | number | readonly string[] | null | undefined,
): string | null | undefined {
  if (raw === undefined || raw === null) return raw;
  if (Array.isArray(raw)) return raw[0] !== undefined ? String(raw[0]) : undefined;
  return String(raw);
}

function SelectField({
  id,
  name,
  form,
  className,
  value,
  defaultValue,
  placeholder,
  disabled,
  required,
  autoComplete,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  title,
  onChange,
  onValueChange,
  onClick,
  onPointerDown,
  onDoubleClick,
  children,
  size,
  editor,
}: SelectFieldProps & {
  size?: "sm";
  editor?: "instrument";
}) {
  const entries = React.useMemo(
    () => parseSelectChildren(children),
    [children],
  );
  const items = React.useMemo(() => toListData(entries), [entries]);
  const normalizedValue = normalizeSelectValue(value);
  const normalizedDefaultValue = normalizeSelectValue(defaultValue);

  const handleValueChange = (next: string | null) => {
    if (next === null) return;
    onValueChange?.(next);
    if (onChange) {
      const target = { value: next };
      onChange({ target, currentTarget: target });
    }
  };

  return (
    <UiSelect
      items={items}
      value={normalizedValue}
      defaultValue={normalizedDefaultValue}
      onValueChange={handleValueChange}
      placeholder={placeholder}
      disabled={disabled}
      required={required}
      name={name}
      form={form}
      autoComplete={autoComplete}
    >
      <UiSelectTrigger
        id={id}
        className={cn(
          "ui-select-field",
          size === "sm" && "text-sm",
          editor === "instrument" && "editor-track-instrument-select",
          className,
        )}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        title={title}
        onClick={onClick}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
      >
        <UiSelectValue className="min-w-0 flex-1 truncate text-left" />
        <ChevronDown size={12} aria-hidden />
      </UiSelectTrigger>
      <UiSelectContent
        sideOffset={4}
        className="z-50 m-0 min-w-(--anchor-width) max-h-[min(24rem,var(--available-height))] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-(--shadow-floating) outline-none origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-(--ease-out) data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 motion-reduce:transition-none"
        onClick={(event) => {
          // Prevent a wrapping <label> from activating the trigger when an option is clicked.
          event.preventDefault();
          onClick?.(event);
        }}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
      >
        {entries.map((entry) =>
          entry.kind === "option" ? (
            <SelectFieldOptionItem key={entry.value} option={entry} />
          ) : (
            <UiSelectGroup
              key={entry.label}
              className="flex flex-col gap-0.5 py-0.5 first:pt-0 last:pb-0"
            >
              <UiSelectGroupLabel className="px-2.5 pt-1.5 pb-1 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase select-none">
                {entry.label}
              </UiSelectGroupLabel>
              {entry.options.map((option) => (
                <SelectFieldOptionItem key={option.value} option={option} />
              ))}
            </UiSelectGroup>
          ),
        )}
      </UiSelectContent>
    </UiSelect>
  );
}

export {
  SelectField,
  type SelectFieldChangeEvent,
  type SelectFieldProps,
};
