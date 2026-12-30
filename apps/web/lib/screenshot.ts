import type { StaticImageData } from "next/image";

/** `edit` is edit-dark.png and edit-light.png in docs/assets/screenshots. A wrong name stops the build. */
export async function screenshot(name: string, appearance: "dark" | "light") {
  const file: { default: StaticImageData } = await import(
    `../../../docs/assets/screenshots/${name}-${appearance}.png`
  );
  return file.default;
}
