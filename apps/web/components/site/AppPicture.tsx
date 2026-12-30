import { getImageProps, type StaticImageData } from "next/image";

/** How wide globals.css shows it. */
const PHONE_SIZES = "390px";

/** A picture of the app that is light or dark like the page around it. Loads only the one it shows. */
export function AppPicture({
  dark,
  light,
  alt,
  sizes,
  className,
  isFirst = false,
  phone,
}: {
  dark: StaticImageData;
  light: StaticImageData;
  alt: string;
  sizes: string;
  className?: string;
  /** The large picture people see first, which shouldn’t wait for the ones below. */
  isFirst?: boolean;
  /** The part that a phone has room for, so it doesn’t download the rest. */
  phone?: { dark: StaticImageData; light: StaticImageData };
}) {
  const loading = isFirst ? ({ loading: "eager", fetchPriority: "high" } as const) : {};
  const { props } = getImageProps({ src: dark, alt, sizes, ...loading });
  const { props: lightProps } = getImageProps({ src: light, alt, sizes });
  // The size keeps room for it, because a phone's cut has another shape than the whole picture.
  const phoneSource = (src: StaticImageData) => ({
    srcSet: getImageProps({ src, alt, sizes: PHONE_SIZES }).props.srcSet,
    sizes: PHONE_SIZES,
    width: src.width,
    height: src.height,
  });
  return (
    <picture>
      {phone && (
        <>
          <source
            media="(width < 27rem) and (prefers-color-scheme: light)"
            {...phoneSource(phone.light)}
          />
          <source media="(width < 27rem)" {...phoneSource(phone.dark)} />
        </>
      )}
      <source
        media="(prefers-color-scheme: light)"
        srcSet={lightProps.srcSet}
        sizes={lightProps.sizes}
      />
      {/* getImageProps gives it the alt text, sizes and loading. */}
      <img {...props} className={className} />
    </picture>
  );
}
