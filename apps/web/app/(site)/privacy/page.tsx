import type { Metadata } from "next";
import type { ReactNode } from "react";

import { songsAreOn } from "@/lib/songs/settings";

/** Where people write about their data. */
const CONTACT_EMAIL = "siddharthkul1995@gmail.com";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Composer’s website stores about you, and how to have it deleted.",
};

export default function PrivacyPage() {
  return (
    <main id="content" className="site-width pt-[clamp(36px,6vw,80px)]">
      <div className="flex max-w-[65ch] flex-col gap-10">
        <div className="flex flex-col gap-3">
          <h1 className="page-title">
            Privacy
          </h1>
          <p className="text-muted-foreground">
            This page covers Composer’s website, its email lists, Composer accounts, the AI you use
            with your credits, feedback you send from the app, and what the app tells us. Last
            changed on January 1, 2027.
          </p>
        </div>

        <Topic title="What we store">
          <p>
            If you are on the waitlist, we store your email address and when you joined. We use them
            only to email you about Composer’s launch and to invite you to try it.
          </p>
          <p>
            If you sign up for updates, we store the same two things on a separate list, and which kind of
            computer you said you use. We use them only to send you news about Composer and to decide
            which computers to make it for next.
          </p>
          <p>
            If you ask for more credits, we store the same two things on a third list. We use them only
            to email you about credits.
          </p>
          <p>
            If you make an account, we store your email address, when you signed up and when you
            confirmed that you are 18 or older. If you sign in with Google, we also get your name and
            picture from Google. We show the picture only to you, on this site
            and in the app, and both load it from Google. For each browser or app you are signed in on, we
            also store its IP address and what kind it is, for as long as that sign-in lasts.
          </p>
          <p>
            If you buy a plan or credits, Stripe takes your payment and keeps your card details. We
            never see your full card number. We store which plan you have, the credits you got and
            used, and Stripe’s numbers for your payments.
          </p>
          <p>
            If you use AI in the Composer app with your credits, we store a record of each request:
            the time, the AI model, how much it used and what it cost. With it goes a scrambled form
            of your IP address, which we use to stop abuse. Your chats, songs, audio and what you
            dictate pass through our server. It keeps a copy of each chat answer and each piece of music for
            up to 15 minutes, so that the app can get it again if your connection drops. Only your
            account can get that copy. We keep nothing else of them.
          </p>
          <p>
            If you send feedback from the Composer app, we store what you write, your email address
            if you add it, and the versions of Composer and your computer’s system. We use the address
            only to reply to you.
          </p>
          {songsAreOn() && (
            <p>
              If you publish a song, everyone can see its page, or only people with the link if you choose
              that: the song, its title, cover, text and lyrics, and the name you picked. Your profile is public
              too: your picture, cover, city, text and links, whom you follow and who follows you. So are your
              comments and how many likes a song has. We store who liked a song, but don’t show
              it. If you report something, we store what you write, your email address if you add it, and a
              scrambled form of your IP address.
            </p>
          )}
          <p>
            We don’t sell your details or use them for advertising. The only cookies are the ones
            that sign you in and keep you signed in.
          </p>
          <p>
            We count how this site is used: which pages are opened, which site or link people came
            from, their country and city, and the kind of browser and device. We also count when someone joins
            the waitlist, signs up for updates, asks for more credits, clicks the download button, signs in, or starts or finishes a payment. These counts don’t say who you
            are. Nothing for them is saved in your browser, and we can’t recognize you the next day.
          </p>
          <p>
            When something breaks on this site or in the app, we get a report: the kind of error, where
            in our code it happened, the version, and the kind of browser or system. We cut the error’s
            message off where it could name a file, an address or something you wrote.
          </p>
          <p>
            The app also counts a few things: that you used it, at most once a day; answers in the
            chat and which AI model gave them; music made with AI, which service made it and what kind of
            job it was; exports and their format; when you add a plugin, a sample from your folders or a
            Splice sound, dictate a message or make a recording, but not which plugin or sound; when you
            start and finish signing in; and when your credits don’t cover a request. With each goes
            whether it worked and whether it was your first. Reports and counts from the app never
            include your songs, lyrics, chats, file names or account.
          </p>
          <p>
            To see whether people come back, the app saves a random number on your computer and sends it
            with these counts. It isn’t made from anything about you or your computer, and we don’t
            connect it to your account or email address. Turning the counts off deletes it from your
            computer. Error reports carry another random number, which changes each time you open the app.
          </p>
        </Topic>

        <Topic title="Who else handles it">
          <p>
            Supabase keeps the email lists and accounts, and Vercel runs this site, both on our behalf. Like any web
            host, Vercel also sees technical details of each visit, such as your IP address and
            browser. When you sign in or join an email list, it also checks that you are a person and
            not a program.
            It counts page visits for us as well, with a scrambled code that it drops within a day.
          </p>
          <p>
            PostHog keeps the counts and error reports from this site and the app, and the feedback you
            send from the app, on our behalf. We tell it not to keep your IP address with anything from the app.
          </p>
          <p>
            For the counts of how this site is used, PostHog needs a little more. To tell visitors apart
            within a day, it turns your IP address and browser details into a scrambled code, and then
            deletes your IP address. The next day you get a new code.
          </p>
          <p>
            Stripe handles payments. We give it your email address, and it asks you for your card and
            billing details.
          </p>
          <p>
            AI companies answer what you ask for with your credits. Chats, with the pictures you add and a
            description of your song, go through Vercel to the company whose model you pick: OpenAI, Anthropic or
            Google. When you dictate a message, the recording and the names of your tracks go through
            Vercel to OpenAI, whichever model you pick. Requests for music go to Google, with your audio when you ask to change or build
            on it. If you pick ElevenLabs for new songs, your description and lyrics go through Vercel to ElevenLabs instead. We don’t tell them who you are. They keep what they get for a time that their own
            terms set. Google keeps songs for up to 55 days, so that you can still change them.
          </p>
          {songsAreOn() && (
            <p>
              Supabase keeps the songs and profile pictures you publish. Before a profile picture goes up, it goes
              through Vercel to Google, without your name, to check that it is fit for a public page. To catch spam, a comment and the song’s title go through
              Vercel to Google, without your name. If that finds a problem, the song’s owner decides whether
              the comment is shown.
            </p>
          )}
          <p>
            If you use your own keys in the app instead, your requests go straight to those
            companies and not through us.
          </p>
          <p>
            The app also connects to a few others, which see your IP address as any website does. It looks for
            updates on GitHub every few hours. The first time you split a sound into stems, or ask it to
            understand a sample, it may download a model for that from Hugging Face. If you connect Splice, your searches and downloads there go to
            Splice, under your own account.
          </p>
        </Topic>

        <Topic title="What stays on your computer">
          <p>
            Your songs and recordings are files on your computer, and we get none of them unless you publish a
            song or use AI on it with your credits. Each song’s chat is saved in the song’s folder, so anyone
            you give that folder to can read it.
          </p>
          <p>
            While Composer is open, other apps on your computer can read and change the song you have open.
            That is how apps such as Cursor work with it. Websites can’t. In versions after 0.1.7, you can turn
            this off in Settings, under MCP server.
          </p>
        </Topic>

        <Topic title="How long we keep it">
          <p>
            We delete the waitlist 12 months after Composer opens to everyone,
            or your address sooner if you ask. We keep an address on the updates and credits lists
            until you ask us to take it off. We keep an account until you delete it on your account page, or ask us to.
            That also ends your plan and removes your card from Stripe, which keeps a record of past payments. It doesn’t
            take you off the email lists. The records of what AI requests cost
            stay after that, without a link to your account. We erase the scrambled form of your IP address
            from them after 30 days, as soon as anyone next uses AI with credits.
          </p>
          {songsAreOn() && (
            <p>
              You can delete your songs, comments and profile pictures yourself, at any time. Deleting your
              account deletes them, your profile, your likes and whom you follow too. The scrambled form of your
              IP address in a report is erased in the same way as in the records of AI requests.
            </p>
          )}
          <p>
            Free credits are for one time only. To tell that you had yours, we keep a scrambled code
            made from your email address, also after your account is deleted. If you got the larger
            welcome credits, we also keep a scrambled form of the IP address you signed up from.
          </p>
          <p>
            We keep counts, error reports and the feedback you send for about two years at most. Vercel
            shows us its counts of page visits for one year, and may keep them for longer.
          </p>
        </Topic>

        <Topic title="Your choices">
          <p>
            If you don’t want to be counted, turn on Global Privacy Control or “Do Not Track” in your
            browser or a browser extension. We then leave your visits and your browser’s errors out.
          </p>
          <p>
            In the app, turn off “Share crash reports and usage counts” in Settings, under General. It
            then sends neither.
          </p>
          <p>You can delete your account at the bottom of your account page.</p>
          <p>
            Write to{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-4">
              {CONTACT_EMAIL}
            </a>{" "}
            to see what we store about you, correct it, have it deleted or leave an email list. Depending on where you live, you may also have the right to complain to
            your data protection authority.
          </p>
        </Topic>

        <Topic title="Who we are">
          <p>
            Composer is made by New York Compute, which is responsible for this data. You can reach us
            at the email address above. The email lists and accounts are only for people who are 18 or
            older.
          </p>
        </Topic>
      </div>
    </main>
  );
}

function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}
