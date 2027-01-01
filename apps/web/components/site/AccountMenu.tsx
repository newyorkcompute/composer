"use client";

import { CircleUserRound, LogOut, UserRoundCheck, WalletCards } from "lucide-react";
import Link from "next/link";
import { useTransition, type ComponentProps } from "react";

import { Avatar } from "@composer/ui/components/avatar";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { cn } from "@composer/ui/lib/utils";

import { signOut } from "@/app/(account)/account/actions";
import type { AccountAnswer } from "@/app/api/account/route";

/** The picture of whoever is signed in, which opens the way to their profile and account. */
export function AccountMenu({
  account: { email, picture, profilePath },
  className,
}: {
  account: NonNullable<AccountAnswer>;
  className: string;
}) {
  const [isSigningOut, startSigningOut] = useTransition();
  return (
    <Menu>
      <MenuTrigger aria-label="Your account" className={cn(className, isSigningOut && "opacity-50")}>
        <Avatar name={email} picture={picture} />
      </MenuTrigger>
      <MenuContent align="end" className="w-60">
        <MenuGroup>
          <MenuGroupLabel className="truncate px-2.5 py-2 text-sm text-muted-foreground">{email}</MenuGroupLabel>
          {profilePath && (
            <>
              <Item render={<Link href={profilePath} />}>
                <MenuItemIcon>
                  <CircleUserRound />
                </MenuItemIcon>
                Your profile
              </Item>
              <Item render={<Link href="/following" />}>
                <MenuItemIcon>
                  <UserRoundCheck />
                </MenuItemIcon>
                Following
              </Item>
            </>
          )}
          <Item render={<Link href="/account" />}>
            <MenuItemIcon>
              <WalletCards />
            </MenuItemIcon>
            Account & credits
          </Item>
        </MenuGroup>
        <MenuSeparator />
        <Item onSelect={() => startSigningOut(() => signOut())}>
          <MenuItemIcon>
            <LogOut />
          </MenuItemIcon>
          Sign out
        </Item>
      </MenuContent>
    </Menu>
  );
}

/** As tall as the website's other controls, for touch and for a mouse. */
const Item = (props: Omit<ComponentProps<typeof MenuItem>, "className">) => (
  <MenuItem className="min-h-11 cursor-pointer text-sm pointer-fine:min-h-9 [&_svg]:size-4 [&_svg]:text-muted-foreground" {...props} />
);
