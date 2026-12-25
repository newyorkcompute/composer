"use client";

import { IS_MAC } from "@/lib/editor/is-mac";
import { SHORTCUT_GROUPS, shortcutLabel } from "@/lib/editor/shortcut-list";
import { SettingsGroup } from "./SettingsParts";

export function ShortcutsSettingsSection() {
  return (
    <div className="grid gap-6">
      {SHORTCUT_GROUPS.map(({ title, shortcuts }) => (
        <section key={title}>
          <h3 className="mb-2 text-sm font-medium">{title}</h3>
          <SettingsGroup>
            {shortcuts.map(({ action, keys }) => (
              <div
                key={action}
                className="flex items-center justify-between gap-6 px-4 py-2 text-sm"
              >
                <span>{action}</span>
                <span className="flex shrink-0 gap-1.5">
                  {keys.map((combination) => (
                    <kbd
                      key={combination}
                      className="min-w-6 rounded-md border border-border bg-muted px-1.5 py-0.5 text-center font-sans text-xs"
                    >
                      {shortcutLabel(combination, IS_MAC)}
                    </kbd>
                  ))}
                </span>
              </div>
            ))}
          </SettingsGroup>
        </section>
      ))}
    </div>
  );
}
