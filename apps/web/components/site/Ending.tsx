import { ComputerChoice } from "@/components/site/ComputerChoice";
import { DownloadForMacLabel } from "@/components/site/DownloadForMacLabel";
import { EmailForm } from "@/components/site/EmailForm";
import { FreeOfferLine } from "@/components/site/FreeOfferLine";
import { MainDownloadButton } from "@/components/site/MainDownloadButton";

/** The end of the home page: the download once more, and a list for those who can't use it yet. */
export function Ending() {
  return (
    <section className="flex flex-col gap-[clamp(48px,5vw,72px)]">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-8">
        <div className="flex flex-col gap-4">
          <h2 className="hero-title">What do you hear?</h2>
          <FreeOfferLine className="text-lg leading-[30px] text-muted-foreground" />
        </div>
        <MainDownloadButton>
          <DownloadForMacLabel />
        </MainDownloadButton>
      </div>
      <div
        id="updates"
        className="grid items-start gap-x-8 gap-y-6 border-t border-border pt-8 lg:grid-cols-2"
      >
        <div className="flex flex-col gap-1">
          <h3 className="text-lg font-medium text-balance">Not on a Mac with an Apple chip?</h3>
          <p className="max-w-[44ch] text-[0.9375rem] leading-6 text-pretty text-muted-foreground">
            Composer doesn’t run on your computer yet. Tell us what you use, and help us decide what
            comes next.
          </p>
        </div>
        <EmailForm list="updates">
          <ComputerChoice />
        </EmailForm>
      </div>
    </section>
  );
}
