import { getImageProps, type StaticImageData } from "next/image";

/** A picture of the app that is light or dark like the page around it. Loads only the one it shows. */
export function AppPicture({
  dark,
  light,
  alt,
  sizes,
  className,
}: {
  dark: StaticImageData;
  light: StaticImageData;
  alt: string;
  sizes: string;
  className?: string;
}) {
  const { props } = getImageProps({ src: dark, alt, sizes });
  const { props: lightProps } = getImageProps({ src: light, alt, sizes });
  return (
    <picture>
      <source
        media="(prefers-color-scheme: light)"
        srcSet={lightProps.srcSet}
        sizes={lightProps.sizes}
      />
      {/* getImageProps gives it the alt text, sizes and lazy loading. */}
      <img {...props} className={className} />
    </picture>
  );
}
