import googleLogo from "@composer/ui/company-logos/google.svg";
import { CompanyLogo, type LogoCompany } from "@composer/ui/components/company-logo";

const COMPANIES: { id: LogoCompany; name: string }[] = [
  { id: "google", name: "Google" },
  { id: "openai", name: "OpenAI" },
  { id: "anthropic", name: "Anthropic" },
  { id: "elevenlabs", name: "ElevenLabs" },
  { id: "acemusic", name: "ACE Music" },
  { id: "mureka", name: "Mureka" },
];

/** Whose models work in Composer, for the chat and for music. */
export function ModelCompanies() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <p className="text-muted-foreground">Works with models from</p>
      <ul className="flex items-center gap-4">
        {COMPANIES.map(({ id, name }) => (
          <li key={id}>
            <CompanyLogo company={id} googleLogo={googleLogo.src} className="size-4" />
            <span className="sr-only">{name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
