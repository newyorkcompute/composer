import { AppPicture } from "@/components/site/AppPicture";
import { screenshot } from "@/lib/screenshot";

/** A picture of the app from docs/assets/screenshots, by its name. */
export async function PostPicture({
  name,
  ...picture
}: {
  name: string;
  alt: string;
  sizes: string;
  className?: string;
  isFirst?: boolean;
}) {
  const [dark, light] = await Promise.all([screenshot(name, "dark"), screenshot(name, "light")]);
  return <AppPicture dark={dark} light={light} {...picture} />;
}
