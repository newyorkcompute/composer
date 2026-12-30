"use client";

import { useEffect, useState } from "react";

import { Avatar } from "@composer/ui/components/avatar";

import type { ComposerAccountStatus } from "../../../shared/composer-account";
import { TransportButton } from "./TransportBarSections";

/** The picture of whoever is signed in. Signed out, there is nothing to show. */
export function AccountButton({ onOpenAccount }: { onOpenAccount: () => void }) {
  const [status, setStatus] = useState<ComposerAccountStatus | null>(null);

  useEffect(() => {
    const { account } = window.composer;
    void account.getStatus().then(setStatus);
    return account.onChange(setStatus);
  }, []);

  if (!status?.email) return null;
  return (
    <TransportButton
      label="Composer account"
      tooltip={status.email}
      // Someone else's picture must not stay while theirs loads.
      icon={<AccountPicture key={status.email} email={status.email} />}
      discClassName="flex shrink-0"
      onClick={onOpenAccount}
    />
  );
}

function AccountPicture({ email }: { email: string }) {
  const [picture, setPicture] = useState<string | null>(null);

  useEffect(() => {
    void window.composer.account.getPicture().then(setPicture);
  }, []);

  return <Avatar name={email} picture={picture} className="size-6" />;
}
