import type { Metadata } from "next";
import type { ReactNode } from "react";

import { Page } from "@/components/Page";
import { ContactLink, Topic } from "@/components/site/LegalText";
import { REPOSITORY_URL } from "@/lib/repository";
import { songsAreOn } from "@/lib/songs/settings";
import { TOP_UP } from "@/lib/stripe/catalog";
import { stripeSettings } from "@/lib/stripe/client";

export const metadata: Metadata = {
  title: "Terms",
  description: "The rules for using Composer, your songs, AI credits and paid plans, in plain words.",
};

export default function TermsPage() {
  const payments = stripeSettings();
  return (
    <Page className="site-width pt-[clamp(36px,6vw,80px)]">
      <div className="flex max-w-[65ch] flex-col gap-10">
        <div className="flex flex-col gap-3">
          <h1 className="page-title">Terms</h1>
          <p className="text-muted-foreground">
            These are the rules for Composer’s website, accounts, AI credits and published songs. By making an
            account or using them, you agree to these terms. Last changed on January 1, 2027.
          </p>
        </div>

        <Topic title="In short">
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li>Your songs are yours.</li>
            <li>You need to be 18 or older to have an account.</li>
            <li>Publish only what you made or are allowed to use.</li>
            <li>AI makes mistakes, and each AI company has rules of its own.</li>
            <li>Composer is new. Keep copies of work you care about.</li>
          </ul>
        </Topic>

        <Topic title="The app and the service">
          <p>
            The Composer app is free and open source. Its{" "}
            <TextLink href={`${REPOSITORY_URL}/blob/main/LICENSE`}>MIT license</TextLink> says what you may do with
            the app and its code, and nothing here takes any of that away. You can use the app without an account.
          </p>
          <p>
            These terms are about what we run for you: this website, your account, AI paid with credits, and the
            pages of published songs.
          </p>
          <p>
            If you use your own API keys, or connect Splice or a plugin, your agreement for that is with those
            companies.
          </p>
        </Topic>

        <Topic title="Your account">
          <p>
            You must be 18 or older. Google asks for this too, for its AI. Keep your sign-in to yourself,
            and write to us if you think someone else is using your account.
          </p>
          <p>
            You can delete your account at any time at the bottom of your account page. That deletes your published
            songs, profile and comments, ends your plan right away, and removes any credits you have left. Songs on
            your computer stay there.
          </p>
        </Topic>

        <Topic title="Free credits">
          <p>
            New accounts get free AI credits, once for each person. On the Free plan, you can use a limited amount of
            them a day. Everyone’s free credits also share a daily and a monthly limit, so they can pause for a while. We
            can change or end the offer for new accounts.
          </p>
          <p>
            Credits only pay for AI in Composer. They aren’t money, and you can’t sell them or give them to someone
            else. Please don’t make extra accounts to get more, or use programs to drain them. If that happens, we
            can take the free credits back and pause AI for those accounts.
          </p>
        </Topic>

        {payments && (
          <Topic title="Plans and payments">
            <p>
              <TextLink href="/pricing">Pricing</TextLink> shows what each plan costs and includes. A plan renews
              every month, and your card is charged each time, until you cancel. You can cancel on your account page
              at any time, and you keep the plan until the month you paid for ends.
            </p>
            <p>
              A plan’s credits are for that month, and unused ones don’t carry over. Extra credits that you buy,{" "}
              {TOP_UP.credits} for ${TOP_UP.dollars}, don’t run out. Moving up to Pro starts a new month right away,
              with the unused part of Plus taken off the price. Moving down to Plus waits until your month ends. If a
              payment fails, AI pauses until it goes through.
            </p>
            <p>
              {payments.STRIPE_MANAGED_PAYMENTS === "on" ? (
                <>
                  Payments go through Link, a company of Stripe. Link is the seller on your receipt and card
                  statement, adds any tax, and has{" "}
                  <TextLink href="https://link.com/terms">terms of its own</TextLink> for the payment. Composer
                  provides what you bought.
                </>
              ) : (
                "Composer sells the plans and credits, and Stripe takes the payment."
              )}
            </p>
            <p>
              If you want your money back, write to us within 14 days of a payment. We’ll refund it, less the share
              of its credits that you have used. If the law where you live gives you more than that, you have that
              too.
            </p>
            <p>
              If we raise the price of your plan, we’ll email you at least 30 days before you pay the new price, so
              that you can cancel first.
            </p>
          </Topic>
        )}

        <Topic title="Your songs">
          <p>
            What you make in Composer is yours. We claim no rights to your songs, recordings, lyrics or chats.
            When you use AI with credits, you let us send what it needs to the AI company and bring the answer back.
          </p>
          <p>
            You are responsible for what you put in. Use samples, recordings, lyrics and voices only if you made
            them or are allowed to.
          </p>
        </Topic>

        <Topic title="What AI makes">
          <p>
            Between you and us, what AI makes for you in Composer is yours too. Three things to know:
          </p>
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li>
              Someone else may get something similar. In some countries, music made only by AI has no copyright.
            </li>
            <li>
              It can be wrong, or sound like a song that exists. Listen and check before you release it.
            </li>
            <li>An answer or song that you don’t like still uses credits.</li>
          </ul>
          <p>
            The company whose AI you pick has rules for what you ask for and what you do with the result, and you
            agree to follow them: <TextLink href="https://policies.google.com/terms/generative-ai/use-policy">Google</TextLink>,{" "}
            <TextLink href="https://openai.com/policies/usage-policies/">OpenAI</TextLink>,{" "}
            <TextLink href="https://www.anthropic.com/legal/aup">Anthropic</TextLink> and{" "}
            <TextLink href="https://elevenlabs.io/music-terms">ElevenLabs</TextLink>. ElevenLabs, for example, limits
            the use of its music in film, TV, radio and games. Google and OpenAI don’t
            allow using the results to build AI that competes with theirs.
          </p>
        </Topic>

        {songsAreOn() && (
          <>
            <Topic title="Publishing a song">
              <p>
                A song you publish stays yours. You let us store it, turn it into the formats we need, and play and
                show it with its title, cover, text and lyrics on Composer and in previews of its link. That is all
                we may do with it. We don’t sell it or train AI on it. This ends when you delete the song, though
                a page that is already open may play it for up to an hour more.
              </p>
              <p>
                By publishing, you tell us that you made the song, or are allowed to publish everything in it. Songs
                with music by ElevenLabs can’t be published here for now. If you pick “Only people with the link”,
                anyone who gets the link can listen.
              </p>
              <p>
                Your profile and comments stay yours too, and we may show them for as long as they are here. The owner
                of a song can delete comments on it. Comments that look like spam or abuse wait until the owner lets
                them through.
              </p>
            </Topic>

            <Topic title="Reports and removals">
              <p>
                If a song, comment or profile breaks these terms, use the Report button there. You don’t need an account.
              </p>
              <p>
                If someone uses your music without permission, report the song or write to us with the link, what is
                yours, and how to reach you. If it looks right to us, we’ll take the song down.
              </p>
              <p>
                If we take down something of yours, we’ll email you why, unless the law doesn’t let us. If you think
                we got it wrong, reply, and we’ll look again. We close the accounts of people who keep publishing
                what isn’t theirs.
              </p>
            </Topic>
          </>
        )}

        <Topic title="What isn’t allowed">
          <p>Don’t use Composer’s website, AI or song pages to:</p>
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li>break the law or someone’s rights</li>
            <li>threaten, harass or spread hate</li>
            <li>show or imitate a real person in an intimate or misleading way without their consent</li>
            <li>sexualize anyone under 18</li>
            <li>send spam, or fake likes, follows, comments or reports</li>
            <li>break in, overload our servers, get around limits, or resell our AI</li>
          </ul>
          <p>
            If you do, we can remove what you posted, pause AI for you or close your account. We’ll warn you first
            when it isn’t serious or urgent.
          </p>
        </Topic>

        <Topic title="If something goes wrong">
          <p>
            Composer is new and changes often. We work to keep it running, but we provide it as it is, without
            promising that it will always work, have no mistakes or fit what you need. Our service doesn’t back up
            the songs on your computer, so keep your own copies.
          </p>
          <p>
            As far as the law allows, we aren’t responsible for lost work, lost income or other indirect losses. If
            we do owe you something, it is at most what you paid us in the 12 months before, or $50 if that is more.
          </p>
          <p>
            Some laws don’t allow limits like these. Nothing here takes away rights that the law gives you as a
            consumer, or limits what we owe for harm that we cause on purpose or by gross negligence.
          </p>
        </Topic>

        <Topic title="Changes and endings">
          <p>
            We can change or stop parts of the service. If we close it, or close your account though you kept to
            these terms, we’ll refund the credits you paid for and haven’t used.
          </p>
          <p>
            We can change these terms too. The date at the top says when we last did. If a change matters to you,
            we’ll tell you by email or on this site before it starts. If you don’t agree, you can stop using the
            service and delete your account.
          </p>
          <p>If one part of these terms turns out not to hold, the rest still does.</p>
        </Topic>

        <Topic title="Who we are">
          <p>
            Composer is made by New York Compute. Write to <ContactLink /> about anything here. <TextLink href="/privacy">Privacy</TextLink>{" "}
            says what we store about you.
          </p>
        </Topic>
      </div>
    </Page>
  );
}

function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="underline underline-offset-4">
      {children}
    </a>
  );
}
