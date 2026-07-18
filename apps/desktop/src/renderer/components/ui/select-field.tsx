import * as React from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

function SelectField({
  className,
  children,
  ...props
}: React.ComponentProps<"select">) {
  return (
    <span className={cn("ui-select-field", className)}>
      <select data-slot="select-field" {...props}>
        {children}
      </select>
      <ChevronDown size={12} aria-hidden />
    </span>
  );
}

export { SelectField };
