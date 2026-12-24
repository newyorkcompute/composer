import { z } from "zod";

/** How large the whole interface is drawn, in percent. */
export const INTERFACE_SIZES = [80, 90, 100, 110, 125, 150] as const;

export const interfaceSizeSchema = z.literal(INTERFACE_SIZES);

export type InterfaceSize = z.infer<typeof interfaceSizeSchema>;
