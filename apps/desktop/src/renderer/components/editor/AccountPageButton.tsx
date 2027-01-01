import { Button } from "@composer/ui/components/button";

/** The way to someone's credits and plan, which are on the website. */
export function AccountPageButton({ size }: { size: "xs" | "sm" }) {
  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      onClick={() => void window.composer.account.openPage("account")}
    >
      Open account page
    </Button>
  );
}
